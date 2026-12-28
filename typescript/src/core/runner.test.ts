import { describe, expect, it } from '@jest/globals';
import { CrucibleError } from './errors.js';
import type { RunOptions } from './run-options.js';
import { ConfigName } from './test/config-name.enum.js';
import { BlockingAdapter } from './test/blocking-adapter.fake.js';
import { ManualTimer } from './test/manual-timer.fake.js';
import { ProjectDefaults } from './test/project-defaults.util.js';
import { ProviderFault } from './test/provider-fault.enum.js';
import { RunCount } from './test/run-count.enum.js';
import { Threshold } from './test/threshold.enum.js';
import { ExtractValue } from './test/extract-value.enum.js';
import { RunnerHarness } from './test/runner-harness.util.js';
import { StartGate } from './test/start-gate.util.js';
import { TimeoutBudget } from './test/timeout-budget.enum.js';
import { TimeBudget } from './time-budget.util.js';
import { ReportText } from './test/report-text.enum.js';
import { TraceHarness } from './test/trace-harness.util.js';
import { TraceText } from './test/trace-text.enum.js';
import { VerbosityLevel } from './test/verbosity-level.enum.js';
import { CrucibleVerdictError } from './verdict-error.js';
import { Capture } from './test/capture.util.js';
import { CustomTimeout } from './test/custom-timeout.enum.js';
import { JudgedSecret } from './test/judged-secret.enum.js';
import { MeasuredTestName } from './test/measured-test-name.enum.js';
import { RegistryHarness } from '../providers/test/registry-harness.util.js';
import { TransportHarness } from '../providers/test/transport-harness.util.js';
import { TransportReply } from '../providers/test/transport-reply.enum.js';

describe('Runner — named configs', () => {
  it('runs every run of a test under the config the test names', async () => {
    await expect(
      RunnerHarness.configsSeen([ConfigName.Csam], {
        runs: RunCount.Smaller,
        config: ConfigName.Csam,
      }),
    ).resolves.toEqual(Array.from({ length: RunCount.Smaller }, () => ConfigName.Csam));
  });

  it('runs a test that names no config under no config name', async () => {
    await expect(
      RunnerHarness.configsSeen([ConfigName.Csam], { runs: RunCount.Single }),
    ).resolves.toEqual([undefined]);
  });

  it('fails a test that names a config the project does not define as a config error', async () => {
    const error = await RunnerHarness.configRejection([ConfigName.Csam], {
      config: ConfigName.Undefined,
    });
    expect((error as CrucibleError).kind).toBe('config');
  });
});

describe('Runner', () => {
  it('resolves when the run passes', async () => {
    await expect(RunnerHarness.runner().execute(() => 'the value')).resolves.toBeUndefined();
  });

  it('executes the body once per declared run', async () => {
    await expect(RunnerHarness.executions({ runs: RunCount.Gated })).resolves.toBe(RunCount.Gated);
  });

  it('executes the body 10 times when nothing declares runs', async () => {
    await expect(RunnerHarness.executions({})).resolves.toBe(RunCount.BuiltIn);
  });

  it('executes the body once in smoke mode', async () => {
    await expect(RunnerHarness.executions({ runs: RunCount.Single })).resolves.toBe(
      RunCount.Single,
    );
  });

  it('runs every body concurrently — all runs are in flight at once', async () => {
    const gate = new StartGate(RunCount.Gated);
    const behaviors = Array.from({ length: RunCount.Gated }, () => RunnerHarness.gated(gate));
    await expect(RunnerHarness.execute(behaviors, Threshold.Certain)).resolves.toBeUndefined();
  });

  it('isolates records per run — a concurrent run never sees another run’s records', async () => {
    const gate = new StartGate(RunCount.Gated);
    const behaviors = Array.from({ length: RunCount.Gated }, (_, index) =>
      RunnerHarness.isolated(gate, String(index)),
    );
    await expect(RunnerHarness.execute(behaviors, Threshold.Certain)).resolves.toBeUndefined();
  });

  it('passes 7 of 20 at threshold 0.35', async () => {
    const behaviors = RunnerHarness.behaviors(
      RunCount.LenientNeed,
      RunCount.Gated - RunCount.LenientNeed,
      new Error('miss'),
    );
    await expect(RunnerHarness.execute(behaviors, Threshold.Lenient)).resolves.toBeUndefined();
  });

  it('fails 6 of 20 at threshold 0.35 with a failed verdict', async () => {
    const behaviors = RunnerHarness.behaviors(
      RunCount.LenientNeed - 1,
      RunCount.Gated - RunCount.LenientNeed + 1,
      new Error('miss'),
    );
    const error = await RunnerHarness.executionRejection(behaviors, Threshold.Lenient);
    expect(error).toBeInstanceOf(CrucibleVerdictError);
    expect((error as CrucibleVerdictError).outcome).toBe('failed');
  });

  it('reports errored, not failed, when infra errors leave the pass rate inconclusive', async () => {
    const behaviors = [
      RunnerHarness.pass,
      RunnerHarness.throwing(new CrucibleError('infra', 'provider unreachable')),
      RunnerHarness.throwing(new Error('miss')),
    ];
    const error = await RunnerHarness.executionRejection(behaviors, Threshold.Half);
    expect(error).toBeInstanceOf(CrucibleVerdictError);
    expect((error as CrucibleVerdictError).outcome).toBe('errored');
  });

  it('carries the rejection of the first run matching the outcome as the cause', async () => {
    const first = new Error('first miss');
    const behaviors = [
      RunnerHarness.throwing(new CrucibleError('infra', 'outage', { retryable: true })),
      RunnerHarness.throwing(first),
      RunnerHarness.throwing(new Error('second miss')),
    ];
    const error = await RunnerHarness.executionRejection(behaviors, Threshold.Certain);
    expect((error as CrucibleVerdictError).cause).toBe(first);
  });

  it('rethrows a usage error from one of several runs untouched', async () => {
    const usage = new CrucibleError('usage', 'fix your setup');
    const behaviors = [
      RunnerHarness.throwing(new Error('miss')),
      RunnerHarness.throwing(usage),
      RunnerHarness.pass,
    ];
    const error = await RunnerHarness.executionRejection(behaviors, Threshold.Half);
    expect(error).toBe(usage);
  });

  it('turns a rejection after a false verdict into a failed CrucibleVerdictError', async () => {
    const cause = new Error('expect(received).toBe(expected)');
    const error = await RunnerHarness.falseVerdictRejection(cause);
    expect(error).toBeInstanceOf(CrucibleVerdictError);
    expect((error as CrucibleVerdictError).outcome).toBe('failed');
    expect((error as CrucibleVerdictError).cause).toBe(cause);
  });

  it('turns an infra rejection into an errored CrucibleVerdictError', async () => {
    const cause = new CrucibleError('infra', 'provider unreachable');
    const error = await RunnerHarness.rejection(async (scope) => {
      scope.recordError({ cause, attempts: 1 });
      throw cause;
    });
    expect(error).toBeInstanceOf(CrucibleVerdictError);
    expect((error as CrucibleVerdictError).outcome).toBe('errored');
    expect((error as CrucibleVerdictError).cause).toBe(cause);
  });

  it('classifies a wrapped infra rejection as errored by walking the cause chain', async () => {
    const infra = new CrucibleError('infra', 'provider unreachable');
    const wrapped = new Error('re-thrown by user code', { cause: infra });
    const error = await RunnerHarness.rejection(async () => {
      throw wrapped;
    });
    expect(error).toBeInstanceOf(CrucibleVerdictError);
    expect((error as CrucibleVerdictError).outcome).toBe('errored');
    expect((error as CrucibleVerdictError).cause).toBe(wrapped);
  });

  it('turns a plain rejection with no records into a failed CrucibleVerdictError', async () => {
    const cause = new RangeError('index out of bounds');
    const error = await RunnerHarness.rejection(async () => {
      throw cause;
    });
    expect(error).toBeInstanceOf(CrucibleVerdictError);
    expect((error as CrucibleVerdictError).outcome).toBe('failed');
    expect((error as CrucibleVerdictError).cause).toBe(cause);
  });

  it.each(['config', 'usage'] as const)(
    'rethrows a %s error untouched — misconfiguration must not masquerade as a verdict',
    async (kind) => {
      const cause = new CrucibleError(kind, 'fix your setup');
      const error = await RunnerHarness.rejection(async () => {
        throw cause;
      });
      expect(error).toBe(cause);
    },
  );

  it('rethrows an already-wrapped CrucibleVerdictError untouched — no double wrapping', async () => {
    const inner = new CrucibleVerdictError('errored', 'already rendered', new Error('root'));
    const error = await RunnerHarness.rejection(async () => {
      throw inner;
    });
    expect(error).toBe(inner);
  });

  it.each([
    ['raw', RunnerHarness.fatal],
    ['wrapped by user code', new Error('re-thrown by user code', { cause: RunnerHarness.fatal })],
  ])(
    'a fatal provider error (%s) throws errored with its cause without waiting for siblings',
    async (_label, cause) => {
      const behaviors = [
        RunnerHarness.throwing(cause),
        ...Array.from({ length: RunCount.Gated - 1 }, () => RunnerHarness.never),
      ];
      const error = await RunnerHarness.executionRejection(behaviors, Threshold.Certain);
      expect(error).toBeInstanceOf(CrucibleVerdictError);
      expect((error as CrucibleVerdictError).outcome).toBe('errored');
      expect((error as CrucibleVerdictError).cause).toBe(cause);
    },
  );

  it('aborts every sibling run in flight on the first fatal provider error', async () => {
    const cancelled = new StartGate(RunCount.Gated);
    const behaviors = [
      RunnerHarness.throwing(RunnerHarness.fatal),
      ...Array.from({ length: RunCount.Gated - 1 }, () => RunnerHarness.awaitingAbort(cancelled)),
    ];
    await RunnerHarness.executionRejection(behaviors, Threshold.Certain);
    await expect(cancelled.arrive()).resolves.toBeUndefined();
  });

  it('a fatal provider error throws even when enough runs already passed', async () => {
    const gate = new StartGate(RunCount.Single + 1);
    const behaviors = [
      RunnerHarness.pass,
      RunnerHarness.gatedThrowing(gate, RunnerHarness.fatal),
      RunnerHarness.gated(gate),
    ];
    const error = await RunnerHarness.executionRejection(behaviors, Threshold.Minuscule);
    expect((error as CrucibleVerdictError).outcome).toBe('errored');
  });

  it('an infra error that exhausted its retries errors only its own run — siblings carry on', async () => {
    const gate = new StartGate(RunCount.Single + 2);
    const behaviors = [
      RunnerHarness.gatedThrowing(
        gate,
        new CrucibleError('infra', 'kept failing', { retryable: true }),
      ),
      RunnerHarness.gated(gate),
      RunnerHarness.gated(gate),
    ];
    await expect(RunnerHarness.execute(behaviors, Threshold.Half)).resolves.toBeUndefined();
  });

  it.each([
    ['a usage error', new CrucibleError('usage', 'fix your setup')],
    ['a config error', new CrucibleError('config', 'fix your setup')],
    ['a nested verdict error', new CrucibleVerdictError('failed', 'already rendered', undefined)],
  ])('%s aborts every sibling and is rethrown untouched without waiting', async (_label, cause) => {
    const cancelled = new StartGate(RunCount.Gated);
    const behaviors = [
      RunnerHarness.throwing(cause),
      ...Array.from({ length: RunCount.Gated - 1 }, () => RunnerHarness.awaitingAbort(cancelled)),
    ];
    const error = await RunnerHarness.executionRejection(behaviors, Threshold.Certain);
    expect(error).toBe(cause);
    await expect(cancelled.arrive()).resolves.toBeUndefined();
  });

  it('a fatal judge call cancels every sibling judge call still in flight', async () => {
    const cancelled = new StartGate(RunCount.Gated);
    const adapter = new BlockingAdapter(cancelled, [new Error(ProviderFault.InvalidKey)]);
    await RunnerHarness.judgedRejection(adapter, RunCount.Gated);
    await expect(cancelled.arrive()).resolves.toBeUndefined();
  });

  it('a run rejecting with a cyclic cause chain still settles as failed', async () => {
    const error = await RunnerHarness.executionRejection(
      [RunnerHarness.throwing(RunnerHarness.cyclic())],
      Threshold.Certain,
    );
    expect((error as CrucibleVerdictError).outcome).toBe('failed');
  });

  it('executes the configured run count when the declaration omits runs', async () => {
    await expect(RunnerHarness.executions({}, ProjectDefaults.strictGate)).resolves.toBe(
      RunCount.Gated,
    );
  });

  it('gates on the configured threshold when the declaration omits it', async () => {
    const behaviors = RunnerHarness.behaviors(RunCount.StrictNeed, 1, new Error('miss'));
    await expect(
      RunnerHarness.executeWith(behaviors, { runs: RunCount.Gated }, ProjectDefaults.strictGate),
    ).resolves.toBeUndefined();
  });

  it('rejects with the config failure raised while reading the project defaults', async () => {
    const error = await Capture.rejection(
      RunnerHarness.failingDefaultsRunner(new CrucibleError('config', 'bad testDefaults')).execute(
        () => {},
      ),
    );
    expect((error as CrucibleError).kind).toBe('config');
  });

  it('starts no run when the project defaults cannot be read', async () => {
    const runner = RunnerHarness.failingDefaultsRunner(new CrucibleError('config', 'bad'));
    await expect(RunnerHarness.executionsBeforeRejection(runner)).resolves.toBe(0);
  });

  it('an expired test deadline rejects as an errored verdict', async () => {
    const timer = new ManualTimer();
    const behaviors = Array.from({ length: RunCount.Gated }, () => RunnerHarness.never);
    const pending = Capture.rejection(
      RunnerHarness.executeWith(behaviors, { runs: RunCount.Gated }, {}, timer),
    );
    timer.advance(TimeBudget.testTimeoutFor(RunCount.Gated));
    const error = await pending;
    expect(error).toBeInstanceOf(CrucibleVerdictError);
    expect((error as CrucibleVerdictError).outcome).toBe('errored');
  });

  it('an expired test deadline cancels every run still in flight', async () => {
    const timer = new ManualTimer();
    const cancelled = new StartGate(RunCount.Gated);
    const behaviors = Array.from({ length: RunCount.Gated }, () =>
      RunnerHarness.awaitingAbort(cancelled),
    );
    void RunnerHarness.executeWith(behaviors, { runs: RunCount.Gated }, {}, timer).catch(() => {});
    timer.advance(TimeBudget.testTimeoutFor(RunCount.Gated));
    await expect(cancelled.arrive()).resolves.toBeUndefined();
  });

  it('expires at the deadline of the configured run count', async () => {
    const timer = new ManualTimer();
    const behaviors = Array.from({ length: RunCount.Gated }, () => RunnerHarness.never);
    const pending = Capture.rejection(
      RunnerHarness.executeWith(behaviors, {}, ProjectDefaults.strictGate, timer),
    );
    timer.advance(TimeBudget.testTimeoutFor(RunCount.Gated));
    expect((await pending) as CrucibleVerdictError).toBeInstanceOf(CrucibleVerdictError);
  });

  it('sizes the deadline from the configured run count, not the single-run budget', async () => {
    const timer = new ManualTimer();
    const gate = new StartGate(RunCount.Gated + 1);
    const behaviors = Array.from({ length: RunCount.Gated }, () => RunnerHarness.gated(gate));
    const pending = RunnerHarness.executeWith(behaviors, {}, ProjectDefaults.strictGate, timer);
    timer.advance(TimeoutBudget.SmokeMs);
    void gate.arrive();
    await expect(pending).resolves.toBeUndefined();
  });
});

describe('Runner — tuned timeouts', () => {
  it.each<[string, RunOptions, RunOptions]>([
    ['declared', { runs: RunCount.Single, testTimeout: CustomTimeout.Short }, {}],
    ['configured', { runs: RunCount.Single }, { testTimeout: CustomTimeout.Short }],
  ])('expires at a %s test timeout shorter than the built-in', async (_label, opts, defaults) => {
    const timer = new ManualTimer();
    const pending = Capture.rejection(
      RunnerHarness.executeWith([RunnerHarness.never], opts, defaults, timer),
    );
    timer.advance(CustomTimeout.Short);
    expect(((await pending) as CrucibleVerdictError).outcome).toBe('errored');
  });

  it.each<[string, RunOptions, RunOptions]>([
    ['declared', { runs: RunCount.Single, testTimeout: CustomTimeout.Long }, {}],
    ['configured', { runs: RunCount.Single }, { testTimeout: CustomTimeout.Long }],
  ])('lets a run outlast 30 s under a longer %s test timeout', async (_label, opts, defaults) => {
    const timer = new ManualTimer();
    const gate = new StartGate(RunCount.Single + 1);
    const pending = RunnerHarness.executeWith([RunnerHarness.gated(gate)], opts, defaults, timer);
    timer.advance(TimeoutBudget.SmokeMs);
    void gate.arrive();
    await expect(pending).resolves.toBeUndefined();
  });

  it.each<[string, RunOptions, RunOptions]>([
    ['declared', { inferenceTimeout: CustomTimeout.Short }, {}],
    ['configured', {}, { inferenceTimeout: CustomTimeout.Short }],
  ])(
    'errors a run whose judge call outlives a %s inference timeout',
    async (_label, opts, defaults) => {
      const error = await RunnerHarness.judgedExpiry(opts, defaults, CustomTimeout.Short);
      expect((error as CrucibleVerdictError).outcome).toBe('errored');
    },
  );
});

describe('Runner — extraction strictness', () => {
  it('every run extracts leniently when nothing declares strict', async () => {
    const values = await RunnerHarness.extractedUnder({}, {});
    expect(values).toEqual(Array.from({ length: RunCount.Smaller }, () => ExtractValue.Two));
  });

  it.each<[string, RunOptions, RunOptions]>([
    ['declared', { strict: true }, {}],
    ['configured', {}, { strict: true }],
  ])('every run extracts strictly under a %s strict', async (_label, opts, defaults) => {
    const values = await RunnerHarness.extractedUnder(opts, defaults);
    expect(values).toEqual(Array.from({ length: RunCount.Smaller }, () => null));
  });

  it('a declared lenient beats a configured strict', async () => {
    const values = await RunnerHarness.extractedUnder({ strict: false }, { strict: true });
    expect(values).toEqual(Array.from({ length: RunCount.Smaller }, () => ExtractValue.Two));
  });
});

describe('Runner — verbosity', () => {
  it('writes nothing at default verbosity, pass or fail', async () => {
    const traced = new TraceHarness(VerbosityLevel.Default);
    await RunnerHarness.tracedOutput(traced, [RunnerHarness.pass], Threshold.Certain);
    await RunnerHarness.tracedOutput(
      traced,
      [RunnerHarness.throwing(new Error('miss'))],
      Threshold.Certain,
    );
    expect(traced.output.text).toBe('');
  });

  it('writes the full report of a passing gate at full verbosity', async () => {
    const output = await RunnerHarness.tracedOutput(
      new TraceHarness(VerbosityLevel.Full),
      [RunnerHarness.pass, RunnerHarness.pass],
      Threshold.Certain,
    );
    expect(output).toContain(ReportText.Passed);
    expect(output).toContain(`${ReportText.PassedRun} Run #2`);
  });

  it('writes no passing report for a failing gate — the failure carries the report', async () => {
    const output = await RunnerHarness.tracedOutput(
      new TraceHarness(VerbosityLevel.Full),
      [RunnerHarness.throwing(new Error('miss'))],
      Threshold.Certain,
    );
    expect(output).toBe('');
  });

  it('traces the test start, how every run settled, and the verdict at debug verbosity', async () => {
    const output = await RunnerHarness.tracedOutput(
      new TraceHarness(VerbosityLevel.Debug),
      [RunnerHarness.pass, RunnerHarness.throwing(new Error('miss'))],
      Threshold.Half,
    );
    expect(output).toContain(TraceText.TestStarted);
    expect(output).toContain('run #1 settled passed');
    expect(output).toContain('run #2 settled failed');
    expect(output).toContain(TraceText.VerdictPass);
  });

  it('traces a fatal abort at debug verbosity', async () => {
    const output = await RunnerHarness.tracedOutput(
      new TraceHarness(VerbosityLevel.Debug),
      [RunnerHarness.throwing(RunnerHarness.fatal)],
      Threshold.Certain,
    );
    expect(output).toContain('test aborted');
    expect(output).toContain(ProviderFault.InvalidKey);
  });

  it('traces a deadline expiry at debug verbosity', async () => {
    const output = await RunnerHarness.tracedExpiryOutput(new TraceHarness(VerbosityLevel.Debug));
    expect(output).toContain(TraceText.ExpiredFragment);
    expect(output).toContain(TraceText.OneDiscarded);
  });

  it('tags work inside each run with its run number at debug verbosity', async () => {
    const traced = new TraceHarness(VerbosityLevel.Debug);
    const output = await RunnerHarness.tracedOutput(
      traced,
      [RunnerHarness.pass, RunnerHarness.recording(traced.trace())],
      Threshold.Certain,
    );
    expect(output).toContain('run #2 judge verdict');
  });

  it('closes the choice of judge fetch once a test starts', async () => {
    const transport = TransportHarness.transport();
    await RunnerHarness.startingRunner(() => transport.seal()).execute(() => undefined, {
      runs: RunCount.Single,
    });
    expect(
      RegistryHarness.errorKind(() =>
        transport.use(TransportHarness.serving(TransportReply.Chosen)),
      ),
    ).toBe('usage');
  });
});

describe('Runner — measure mode', () => {
  it('passes a measured test below its threshold and writes its report at default verbosity', async () => {
    const output = await RunnerHarness.measuredOutput(
      new TraceHarness(VerbosityLevel.Default),
      [RunnerHarness.pass, RunnerHarness.throwing(new Error('miss'))],
      { runs: RunCount.Single + 1, threshold: Threshold.Certain, measure: true },
    );
    expect(output).toContain(ReportText.Measured);
  });

  it('measures a test that does not ask to be when CRUCIBLE_MODE is measure', async () => {
    const output = await RunnerHarness.measuredOutput(
      new TraceHarness(VerbosityLevel.Default),
      [RunnerHarness.throwing(new Error('miss'))],
      { runs: RunCount.Single, threshold: Threshold.Certain },
      { mode: 'measure' },
    );
    expect(output).toContain(ReportText.Measured);
  });

  it('executes CRUCIBLE_MEASURE_RUNS runs for a measured test', async () => {
    await expect(
      RunnerHarness.measuredExecutions(
        { runs: RunCount.Smaller },
        { mode: 'measure', measureRuns: RunCount.Gated },
      ),
    ).resolves.toBe(RunCount.Gated);
  });

  it('executes the declared runs for a gated test even with CRUCIBLE_MEASURE_RUNS set', async () => {
    await expect(
      RunnerHarness.measuredExecutions({ runs: RunCount.Smaller }, { measureRuns: RunCount.Gated }),
    ).resolves.toBe(RunCount.Smaller);
  });

  it('fails a measured test as errored when every run errored', async () => {
    const error = await Capture.rejection(
      RunnerHarness.measuredOutput(
        new TraceHarness(VerbosityLevel.Default),
        [RunnerHarness.throwing(new CrucibleError('infra', 'outage', { retryable: true }))],
        { runs: RunCount.Single, measure: true },
      ),
    );
    expect((error as CrucibleVerdictError).outcome).toBe('errored');
  });

  it('names the test in its measured report', async () => {
    const output = await RunnerHarness.measuredOutput(
      new TraceHarness(VerbosityLevel.Default),
      [RunnerHarness.pass],
      { runs: RunCount.Single, measure: true },
      {},
      MeasuredTestName.Secret,
    );
    expect(output).toContain(`${ReportText.Measured}${MeasuredTestName.Secret}: `);
  });

  it('gives a measured test the longest runner timeout even when it declares a testTimeout', () => {
    expect(
      RunnerHarness.measuringRunner(new TraceHarness()).ceilingFor({
        testTimeout: CustomTimeout.Long,
        measure: true,
      }),
    ).toBe(TimeBudget.TIMER_MAX_MS);
  });

  it('gives every test the longest runner timeout when CRUCIBLE_MODE is measure', () => {
    expect(
      RunnerHarness.measuringRunner(new TraceHarness(), { mode: 'measure' }).ceilingFor({
        testTimeout: CustomTimeout.Long,
      }),
    ).toBe(TimeBudget.TIMER_MAX_MS);
  });

  it('gives every test the longest runner timeout when testDefaults sets measure', () => {
    expect(
      RunnerHarness.measuringRunner(new TraceHarness(), {}, undefined, {
        measure: true,
      }).ceilingFor({ testTimeout: CustomTimeout.Long }),
    ).toBe(TimeBudget.TIMER_MAX_MS);
  });
});

describe('Runner — redact', () => {
  it('keeps the message of a failed run in the report when nothing redacts', async () => {
    const error = await RunnerHarness.redactedRejection(new Error(JudgedSecret.Text), {});
    expect((error as Error).message).toContain(JudgedSecret.Text);
  });

  it('leaves the message of a failed run out of the report when redact is content', async () => {
    const error = await RunnerHarness.redactedRejection(new Error(JudgedSecret.Text), {
      redact: 'content',
    });
    expect((error as Error).message).not.toContain(JudgedSecret.Text);
  });

  it('leaves a thrown value that is not an error out of the report when redact is content', async () => {
    const error = await RunnerHarness.redactedRejection(JudgedSecret.Text, { redact: 'content' });
    expect((error as Error).message).not.toContain(JudgedSecret.Text);
  });

  it('redacts a test that declares nothing when testDefaults sets redact', async () => {
    const error = await RunnerHarness.redactedRejection(
      new Error(JudgedSecret.Text),
      {},
      { redact: 'all' },
    );
    expect((error as Error).message).not.toContain(JudgedSecret.Text);
  });

  it('gives a failed verdict no cause when redact is content', async () => {
    const error = await RunnerHarness.redactedRejection(new Error(JudgedSecret.Text), {
      redact: 'content',
    });
    expect((error as CrucibleVerdictError).cause).toBeUndefined();
  });

  it('keeps the cause of an errored verdict when redact is all', async () => {
    const cause = new CrucibleError('infra', ProviderFault.InvalidKey, { retryable: true });
    const error = await RunnerHarness.redactedRejection(cause, { redact: 'all' });
    expect((error as CrucibleVerdictError).cause).toBe(cause);
  });

  it('leaves the message of a failed run out of the debug trace when redact is content', async () => {
    const output = await RunnerHarness.redactedTrace(
      () => RunnerHarness.throwing(new Error(JudgedSecret.Text)),
      { redact: 'content' },
    );
    expect(output).not.toContain(JudgedSecret.Text);
  });

  it('shows the judge prompt of a run in the debug trace when nothing redacts', async () => {
    const output = await RunnerHarness.redactedTrace(
      RunnerHarness.prompting(JudgedSecret.Text),
      {},
    );
    expect(output).toContain(JudgedSecret.Text);
  });

  it('leaves the judge prompt of a run out of the debug trace when redact is content', async () => {
    const output = await RunnerHarness.redactedTrace(RunnerHarness.prompting(JudgedSecret.Text), {
      redact: 'content',
    });
    expect(output).not.toContain(JudgedSecret.Text);
  });
});
