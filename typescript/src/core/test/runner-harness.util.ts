import type { ProviderAdapter } from '../../providers/types.js';
import { CrucibleError } from '../errors.js';
import { Reporter } from '../reporter.util.js';
import { Runner } from '../runner.js';
import type { Invocation, RunOptions } from '../run-options.js';
import { RunScope } from '../state.js';
import type { VerdictRecord } from '../state.js';
import { Capture } from './capture.util.js';
import { JudgeHarness } from './judge-harness.util.js';
import { ManualTimer } from './manual-timer.fake.js';
import { ProviderFault } from './provider-fault.enum.js';
import { StartGate } from './start-gate.util.js';
import { BlockingAdapter } from './blocking-adapter.fake.js';
import { DEFAULT_REPORT_SETTINGS } from '../report-settings.js';
import { ReportHarness } from './report-harness.util.js';
import { RunCount } from './run-count.enum.js';
import { TraceHarness } from './trace-harness.util.js';
import { TraceReporter } from '../trace-reporter.js';
import { TimeBudget } from '../time-budget.util.js';
import type { ExtractedValue } from '../extract-type.js';
import { ExtractorHarness } from './extractor-harness.util.js';
import { ExtractTarget } from './extract-target.enum.js';
import { ExtractText } from './extract-text.enum.js';
import { ModeAwareJudge } from './mode-aware-judge.fake.js';
import { TestModel } from '../../providers/test/test-model.enum.js';
import { TraceText } from './trace-text.enum.js';

type RunBehavior = (scope: RunScope) => Promise<void>;

class RunnerHarness {
  static runner(
    scope: RunScope = new RunScope(),
    timer: ManualTimer = new ManualTimer(),
    defaults: RunOptions = {},
  ): Runner {
    return new Runner(scope, new Reporter(), () => defaults, new TraceReporter(), timer.arm);
  }

  static configuredRunner(scope: RunScope, configs: string[]): Runner {
    return new Runner(
      scope,
      new Reporter(),
      () => ({}),
      new TraceReporter(),
      new ManualTimer().arm,
      undefined,
      undefined,
      undefined,
      () => configs,
    );
  }

  static async configsSeen(configs: string[], opts: RunOptions): Promise<(string | undefined)[]> {
    const scope = new RunScope();
    const seen: (string | undefined)[] = [];
    await RunnerHarness.configuredRunner(scope, configs).execute(() => {
      seen.push(scope.config());
    }, opts);
    return seen;
  }

  static configRejection(configs: string[], opts: RunOptions): Promise<unknown> {
    const scope = new RunScope();
    return Capture.rejection(
      RunnerHarness.configuredRunner(scope, configs).execute(
        RunnerHarness.pass.bind(null, scope),
        opts,
      ),
    );
  }

  static startingRunner(onStart: () => void): Runner {
    return new Runner(
      new RunScope(),
      new Reporter(),
      () => ({}),
      new TraceReporter(),
      new ManualTimer().arm,
      onStart,
    );
  }

  static tracedRunner(traced: TraceHarness, timer: ManualTimer = new ManualTimer()): Runner {
    return new Runner(
      traced.scope,
      ReportHarness.reporter(DEFAULT_REPORT_SETTINGS.excerptChars, traced.verbosity),
      () => ({}),
      traced.trace(),
      timer.arm,
    );
  }

  static async tracedOutput(
    traced: TraceHarness,
    behaviors: RunBehavior[],
    threshold: number,
  ): Promise<string> {
    const body = RunnerHarness.sequence(behaviors, traced.scope);
    await RunnerHarness.tracedRunner(traced)
      .execute(body, { runs: behaviors.length, threshold })
      .catch(() => undefined);
    return traced.output.text;
  }

  static async tracedExpiryOutput(traced: TraceHarness): Promise<string> {
    const timer = new ManualTimer();
    const runner = RunnerHarness.tracedRunner(traced, timer);
    const pending = runner
      .execute(() => RunnerHarness.never(traced.scope), { runs: RunCount.Single })
      .catch(() => undefined);
    timer.advance(TimeBudget.testTimeoutFor(RunCount.Single));
    await pending;
    return traced.output.text;
  }

  static sequence(behaviors: RunBehavior[], scope: RunScope): () => Promise<void> {
    let next = 0;
    return () => {
      const behavior = behaviors[next];
      next += 1;
      return behavior!(scope);
    };
  }

  static failingDefaultsRunner(cause: unknown): Runner {
    return new Runner(
      new RunScope(),
      new Reporter(),
      () => {
        throw cause;
      },
      new TraceReporter(),
      new ManualTimer().arm,
    );
  }

  static async rejection(body: (scope: RunScope) => Promise<never>): Promise<unknown> {
    const scope = new RunScope();
    return Capture.rejection(
      RunnerHarness.runner(scope).execute(() => body(scope), { runs: RunCount.Single }),
    );
  }

  static async falseVerdictRejection(cause: unknown): Promise<unknown> {
    return RunnerHarness.rejection(async (scope) => {
      RunnerHarness.recordVerdict(scope, false);
      throw cause;
    });
  }

  static execute(behaviors: RunBehavior[], threshold: number): Promise<void> {
    return RunnerHarness.executeWith(behaviors, { runs: behaviors.length, threshold });
  }

  static executeWith(
    behaviors: RunBehavior[],
    opts: RunOptions,
    defaults: RunOptions = {},
    timer: ManualTimer = new ManualTimer(),
  ): Promise<void> {
    const scope = new RunScope();
    return RunnerHarness.runner(scope, timer, defaults).execute(
      RunnerHarness.sequence(behaviors, scope),
      opts,
    );
  }

  static async executionRejection(behaviors: RunBehavior[], threshold: number): Promise<unknown> {
    return Capture.rejection(RunnerHarness.execute(behaviors, threshold));
  }

  static behaviors(passed: number, failed: number, failure: unknown): RunBehavior[] {
    return [
      ...Array.from({ length: passed }, () => RunnerHarness.pass),
      ...Array.from({ length: failed }, () => RunnerHarness.throwing(failure)),
    ];
  }

  static pass: RunBehavior = async () => {};

  static fatal = new CrucibleError('infra', ProviderFault.InvalidKey, { retryable: false });

  static throwing(cause: unknown): RunBehavior {
    return async () => {
      throw cause;
    };
  }

  static cyclic(): Error {
    const outer = new Error('outer');
    const inner = new Error('inner', { cause: outer });
    outer.cause = inner;
    return outer;
  }

  static recording(trace: TraceReporter): RunBehavior {
    return async (scope) => {
      trace.judgeRecorded(scope.recordVerdict(RunnerHarness.verdict(true)));
    };
  }

  static never: RunBehavior = () => new Promise<void>(() => {});

  static awaitingAbort(cancelled: StartGate): RunBehavior {
    return (scope) =>
      new Promise<void>((resolve) => {
        scope.abortSignal().addEventListener(
          'abort',
          () => {
            void cancelled.arrive();
            resolve();
          },
          { once: true },
        );
      });
  }

  static gatedThrowing(gate: StartGate, cause: unknown): RunBehavior {
    return async () => {
      await gate.arrive();
      throw cause;
    };
  }

  static async judgedRejection(adapter: ProviderAdapter, runs: number): Promise<unknown> {
    const scope = new RunScope();
    const judge = JudgeHarness.judge(adapter, scope);
    return Capture.rejection(
      RunnerHarness.runner(scope).execute(() => judge.judgeCoherent('the response', 'the claim'), {
        runs,
      }),
    );
  }

  static async extractedUnder(opts: RunOptions, defaults: RunOptions): Promise<ExtractedValue[]> {
    const scope = new RunScope();
    const extractor = ExtractorHarness.extractor(new ModeAwareJudge(), scope);
    const values: ExtractedValue[] = [];
    await RunnerHarness.runner(scope, new ManualTimer(), defaults).execute(
      async () => {
        values.push(
          await extractor.extract(ExtractText.Response, ExtractTarget.Apples, { as: 'number' }),
        );
      },
      { runs: RunCount.Smaller, ...opts },
    );
    return values;
  }

  static async judgedExpiry(
    opts: RunOptions,
    defaults: RunOptions,
    advanceMs: number,
  ): Promise<unknown> {
    const timer = new ManualTimer();
    const scope = new RunScope();
    const judge = JudgeHarness.timedJudge(
      new BlockingAdapter(new StartGate(RunCount.Single)),
      scope,
      timer,
    );
    const pending = Capture.rejection(
      RunnerHarness.runner(scope, timer, defaults).execute(
        () => judge.judgeCoherent('the response', 'the claim'),
        { runs: RunCount.Single, ...opts },
      ),
    );
    timer.advance(advanceMs);
    return pending;
  }

  static gated(gate: StartGate): RunBehavior {
    return async () => {
      await gate.arrive();
    };
  }

  static isolated(gate: StartGate, claim: string): RunBehavior {
    return async (scope) => {
      scope.recordVerdict({ ...RunnerHarness.verdict(true), claim });
      await gate.arrive();
      const claims = scope.context().verdicts.map((record) => record.claim);
      if (claims.length !== 1 || claims[0] !== claim) {
        throw new Error(`run ${claim} saw records of other runs: ${claims.join(', ')}`);
      }
    };
  }

  static measuringRunner(
    traced: TraceHarness,
    invocation: Invocation = {},
    testName?: string,
    defaults: RunOptions = {},
  ): Runner {
    return new Runner(
      traced.scope,
      ReportHarness.reporter(DEFAULT_REPORT_SETTINGS.excerptChars, traced.verbosity),
      () => defaults,
      traced.trace(),
      new ManualTimer().arm,
      undefined,
      () => invocation,
      () => testName,
    );
  }

  static async measuredOutput(
    traced: TraceHarness,
    behaviors: RunBehavior[],
    opts: RunOptions,
    invocation: Invocation = {},
    testName?: string,
  ): Promise<string> {
    await RunnerHarness.measuringRunner(traced, invocation, testName).execute(
      RunnerHarness.sequence(behaviors, traced.scope),
      opts,
    );
    return traced.output.text;
  }

  static async measuredExecutions(opts: RunOptions, invocation: Invocation): Promise<number> {
    let executed = 0;
    await RunnerHarness.measuringRunner(new TraceHarness(), invocation).execute(() => {
      executed += 1;
    }, opts);
    return executed;
  }

  static redactedRejection(
    cause: unknown,
    opts: RunOptions,
    defaults: RunOptions = {},
  ): Promise<unknown> {
    return Capture.rejection(
      RunnerHarness.executeWith(
        [RunnerHarness.throwing(cause)],
        { runs: RunCount.Single, ...opts },
        defaults,
      ),
    );
  }

  static async redactedTrace(
    traceable: (trace: TraceReporter) => RunBehavior,
    opts: RunOptions,
  ): Promise<string> {
    const traced = new TraceHarness();
    const behavior = traceable(traced.trace());
    await RunnerHarness.tracedRunner(traced)
      .execute(() => behavior(traced.scope), { runs: RunCount.Single, ...opts })
      .catch(() => undefined);
    return traced.output.text;
  }

  static prompting(prompt: string): (trace: TraceReporter) => RunBehavior {
    return (trace) => async () => {
      trace.providerRequest(TraceText.Provider, { model: TestModel.Generic, prompt }, 1);
    };
  }

  static async executions(opts: RunOptions, defaults: RunOptions = {}): Promise<number> {
    let executed = 0;
    await RunnerHarness.runner(new RunScope(), new ManualTimer(), defaults).execute(() => {
      executed += 1;
    }, opts);
    return executed;
  }

  static async executionsBeforeRejection(runner: Runner): Promise<number> {
    let executed = 0;
    await Capture.rejection(
      runner.execute(() => {
        executed += 1;
      }),
    );
    return executed;
  }

  private static recordVerdict(scope: RunScope, verdict: boolean): void {
    scope.recordVerdict(RunnerHarness.verdict(verdict));
  }

  private static verdict(verdict: boolean): Omit<VerdictRecord, 'seq'> {
    return {
      assertion: 'coherent',
      claim: 'the claim',
      verdict,
      reasoning: 'the reasoning',
      response: 'the response',
      facts: [],
    };
  }
}

export { RunnerHarness };
export type { RunBehavior };
