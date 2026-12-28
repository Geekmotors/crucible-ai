import { Aggregator } from './aggregator.util.js';
import { CrucibleError } from './errors.js';
import { Reporter } from './reporter.util.js';
import { RunOptionsResolver } from './run-options-resolver.util.js';
import { Measurer } from './measurer.util.js';
import type { Invocation, ResolvedRunOptions, RunOptions } from './run-options.js';
import type { RunResult } from './run-result.js';
import type { RunHandle } from './run-handle.js';
import { RunScope, runScope } from './state.js';
import { TimeBudget } from './time-budget.util.js';
import type { RunLedger } from './state.js';
import { TraceReporter } from './trace-reporter.js';
import { CrucibleVerdictError } from './verdict-error.js';
import type { VerdictOutcome } from './verdict-error.js';

type Rethrow = { readonly rethrow: unknown };

type SettledRun = Rethrow | RunResult;

type InFlightRun = {
  readonly context: RunLedger;
  readonly handle: RunHandle;
  readonly settled: Promise<SettledRun>;
};

type RunBody = (run: RunHandle) => unknown;

type Batch =
  | { readonly halt: 'none'; readonly results: RunResult[] }
  | { readonly halt: 'rethrow'; readonly cause: unknown }
  | { readonly halt: 'fatal'; readonly cause: unknown; readonly results: RunResult[] }
  | { readonly halt: 'expired'; readonly results: RunResult[] };

type TestDefaultsSupplier = () => RunOptions;
type InvocationSupplier = () => Invocation;
type TestNameSupplier = () => string | undefined;
type ConfigNamesSupplier = () => readonly string[];
type DeadlineTimer = (ms: number, onExpire: () => void) => () => void;

class Runner {
  private static readonly CEILING_MARGIN_MS = 5000;

  private readonly resolver = new RunOptionsResolver();
  private readonly aggregator = new Aggregator();
  private readonly measurer = new Measurer();

  private static noTestDefaults(): RunOptions {
    return {};
  }

  private static gating(): Invocation {
    return {};
  }

  private static noConfigs(): readonly string[] {
    return [];
  }

  private static unnamed(): string | undefined {
    return undefined;
  }

  private static ignoreStart(): void {}

  private static startTimer(ms: number, onExpire: () => void): () => void {
    const handle = setTimeout(onExpire, ms);
    return () => clearTimeout(handle);
  }

  constructor(
    private readonly scope: RunScope = runScope,
    private readonly reporter: Reporter = new Reporter(),
    private readonly testDefaults: TestDefaultsSupplier = Runner.noTestDefaults,
    private readonly trace: TraceReporter = new TraceReporter(),
    private readonly timer: DeadlineTimer = Runner.startTimer,
    private readonly onStart: () => void = Runner.ignoreStart,
    private readonly invocation: InvocationSupplier = Runner.gating,
    private readonly testName: TestNameSupplier = Runner.unnamed,
    private readonly configNames: ConfigNamesSupplier = Runner.noConfigs,
  ) {}

  ceilingFor(declared: RunOptions): number {
    if (declared.testTimeout === undefined || this.mayMeasure(declared)) {
      return TimeBudget.TIMER_MAX_MS;
    }
    return Math.min(TimeBudget.TIMER_MAX_MS, declared.testTimeout + Runner.CEILING_MARGIN_MS);
  }

  private mayMeasure(declared: RunOptions): boolean {
    if (declared.measure === true) {
      return true;
    }
    try {
      return this.invocation().mode === 'measure' || this.testDefaults().measure === true;
    } catch {
      return true;
    }
  }

  async execute(body: RunBody, opts: RunOptions = {}): Promise<void> {
    this.onStart();
    const resolved = this.resolver.resolve(
      opts,
      this.testDefaults(),
      this.invocation(),
      this.configNames(),
    );
    const options = { ...resolved, runs: resolved.measureRuns ?? resolved.runs };
    const deadlineMs = options.testTimeout;
    this.trace.testStarted(options, deadlineMs);
    const batch = await this.runBatch(body, options);
    if (batch.halt === 'rethrow') {
      throw batch.cause;
    }
    if (batch.halt === 'expired') {
      throw new CrucibleVerdictError(
        'errored',
        this.reporter.renderExpired({ results: batch.results, options, deadlineMs }),
        new CrucibleError('infra', `The test did not finish within ${deadlineMs} ms.`, {
          retryable: true,
        }),
      );
    }
    if (batch.halt === 'fatal') {
      throw new CrucibleVerdictError(
        'errored',
        this.reporter.renderAborted({ results: batch.results, options, fatal: batch.cause }),
        batch.cause,
      );
    }
    if (resolved.measure) {
      this.measure(batch.results, options, resolved.runs);
      return;
    }
    this.judge(batch.results, options);
  }

  private measure(results: RunResult[], options: ResolvedRunOptions, gateRuns: number): void {
    const measurement = this.measurer.measure(
      results.map((result) => result.status),
      options.threshold,
      gateRuns,
    );
    const report = this.reporter.renderMeasured({
      results,
      options,
      measurement,
      gateRuns,
      name: this.testName(),
    });
    if (measurement.outcome === 'errored') {
      throw new CrucibleVerdictError(
        'errored',
        report,
        results.find((result) => result.status === 'errored')?.cause,
      );
    }
    this.trace.reportMeasured(report);
  }

  private judge(results: RunResult[], options: ResolvedRunOptions): void {
    const tally = this.aggregator.tally(
      results.map((result) => result.status),
      options,
    );
    this.trace.verdictReached(tally, options);
    if (tally.zone === 'pass') {
      this.trace.reportPassed(() => this.reporter.renderPassed({ results, tally, options }));
      return;
    }
    const outcome = tally.zone === 'fail' ? 'failed' : 'errored';
    throw new CrucibleVerdictError(
      outcome,
      this.reporter.renderVerdict({ results, tally, options }),
      this.verdictCause(results, outcome, options),
    );
  }

  private verdictCause(
    results: readonly RunResult[],
    outcome: VerdictOutcome,
    options: ResolvedRunOptions,
  ): unknown {
    if (outcome === 'failed' && options.redact !== 'none') {
      return undefined;
    }
    return results.find((result) => result.status === outcome)?.cause;
  }

  private async runBatch(body: RunBody, options: ResolvedRunOptions): Promise<Batch> {
    let release = (): void => {};
    try {
      return await new Promise<Batch>((resolve) => {
        release = this.collect(body, options, resolve);
      });
    } finally {
      release();
    }
  }

  private collect(
    body: RunBody,
    options: ResolvedRunOptions,
    resolve: (batch: Batch) => void,
  ): () => void {
    const controller = new AbortController();
    const runs = Array.from({ length: options.runs }, (_, index) =>
      this.start(body, controller.signal, index + 1, options),
    );
    const settled: (RunResult | undefined)[] = runs.map(() => undefined);
    let pending = options.runs;
    const disarmTimer = this.timer(options.testTimeout, () => {
      if (controller.signal.aborted) {
        return;
      }
      controller.abort();
      const results = this.discardUnsettled(runs, settled);
      this.trace.testExpired(options.testTimeout, results);
      resolve({ halt: 'expired', results });
    });
    runs.forEach((run, index) => {
      void run.settled.then((outcome) => {
        if (controller.signal.aborted) {
          return;
        }
        if ('rethrow' in outcome) {
          controller.abort();
          resolve({ halt: 'rethrow', cause: outcome.rethrow });
          return;
        }
        settled[index] = outcome;
        this.trace.runSettled(index + 1, outcome, options.redact);
        if (this.isFatal(outcome)) {
          controller.abort();
          const results = this.discardUnsettled(runs, settled);
          this.trace.testAborted(outcome.cause, results);
          resolve({ halt: 'fatal', cause: outcome.cause, results });
          return;
        }
        pending -= 1;
        if (pending === 0) {
          resolve({ halt: 'none', results: settled as RunResult[] });
        }
      });
    });
    return () => {
      disarmTimer();
      runs.forEach((run) => run.handle.close());
    };
  }

  private discardUnsettled(
    runs: readonly InFlightRun[],
    settled: readonly (RunResult | undefined)[],
  ): RunResult[] {
    return runs.map(
      (run, index) => settled[index] ?? { status: 'discarded', context: run.context },
    );
  }

  private start(
    body: RunBody,
    signal: AbortSignal,
    run: number,
    options: ResolvedRunOptions,
  ): InFlightRun {
    return this.scope.enterRun(
      () => {
        const handle = this.scope.handle();
        return { context: this.scope.context(), handle, settled: this.settle(body, handle) };
      },
      signal,
      run,
      options.inferenceTimeout,
      options.strict,
      options.redact,
      options.config,
    );
  }

  private async settle(body: RunBody, handle: RunHandle): Promise<SettledRun> {
    try {
      await body(handle);
      return { status: 'passed', context: this.scope.context() };
    } catch (cause) {
      return this.classify(cause);
    } finally {
      handle.close();
    }
  }

  private classify(cause: unknown): SettledRun {
    if (cause instanceof CrucibleVerdictError) {
      return { rethrow: cause };
    }
    const crucible = this.firstCrucibleInChain(cause);
    if (crucible !== undefined && crucible.kind !== 'infra') {
      return { rethrow: cause };
    }
    const status = crucible !== undefined ? 'errored' : 'failed';
    return { status, cause, context: this.scope.context() };
  }

  private isFatal(result: RunResult): boolean {
    const crucible = this.firstCrucibleInChain(result.cause);
    return crucible?.kind === 'infra' && crucible.retryable !== true;
  }

  private firstCrucibleInChain(cause: unknown): CrucibleError | undefined {
    const visited = new Set<unknown>();
    let current = cause;
    while (current !== null && current !== undefined && !visited.has(current)) {
      if (current instanceof CrucibleError) {
        return current;
      }
      visited.add(current);
      current = current instanceof Error ? current.cause : undefined;
    }
    return undefined;
  }
}

export { Runner };
export type {
  ConfigNamesSupplier,
  DeadlineTimer,
  InvocationSupplier,
  RunBody,
  TestDefaultsSupplier,
  TestNameSupplier,
};
