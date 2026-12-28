import type { RunOptions as ResolvableRunOptions } from '../core/run-options.js';

type RunOptions = {
  /**
   * How many times the whole test body (arrange, act, assert) executes. All
   * runs start at once. Each run calls your system under test and the judge,
   * so 10 runs cost 10 runs of your system and 10 judge calls per assertion.
   * Integer ≥ 1.
   *
   * @default the enclosing crucible.describe, else testDefaults.runs, else 10
   */
  readonly runs?: ResolvableRunOptions['runs'];
  /**
   * Minimum fraction of runs that must pass for the test to pass; the number
   * of runs needed is rounded up, so 0.9 of fewer than 10 runs needs every
   * run. Number in (0, 1].
   *
   * @default the enclosing crucible.describe, else testDefaults.threshold, else 0.9 (9 of 10 runs)
   */
  readonly threshold?: ResolvableRunOptions['threshold'];
  /**
   * Milliseconds each `crucible.coherent()` or `crucible.extract()` judge
   * reply attempt may take, provider retries included. Integer from 1 to
   * 2147483647.
   *
   * @default the enclosing crucible.describe, else testDefaults.inferenceTimeout, else 30000
   */
  readonly inferenceTimeout?: ResolvableRunOptions['inferenceTimeout'];
  /**
   * Milliseconds the whole test may take, every run included. A trailing
   * `timeout` argument to `crucible.it()` sets the same budget. Integer from
   * 1 to 2147483647.
   *
   * @default the enclosing crucible.describe, else testDefaults.testTimeout, else 30000 + 1000 × (runs − 1) (39000 for 10 runs)
   */
  readonly testTimeout?: ResolvableRunOptions['testTimeout'];
  /**
   * Extraction strictness for every assertion that supports it (today
   * `crucible.extract()`). `false` (lenient) takes the value a reply leans
   * to: "I think so" is `true`, "probably two" is `2`; a genuine split
   * ("two or three"), a bare negation, "I don't know" or no answer stay
   * `null`. `true` treats any hedge as `null`. An `extract()` call's own
   * `strict` wins over this.
   *
   * @default the enclosing crucible.describe, else testDefaults.strict, else false (lenient)
   */
  readonly strict?: ResolvableRunOptions['strict'];
  /**
   * Measure this test instead of gating it: every run executes, the test
   * never fails on its pass rate, and a report with the pass rate, its likely
   * range and a suggested gate for `runs` prints at every verbosity. The test
   * still fails if no run settles (every run errored), on a fatal provider
   * error or at its deadline. `CRUCIBLE_MODE=measure` measures every test in
   * an invocation without this option; `CRUCIBLE_MEASURE_RUNS` sets how many
   * runs a measured test executes (default: `runs`).
   *
   * @default the enclosing crucible.describe, else testDefaults.measure, else false
   */
  readonly measure?: ResolvableRunOptions['measure'];
  /**
   * What Crucible leaves out of everything it prints for this test: the
   * failure report, the passing report and the debug trace. `'content'`
   * replaces the judged text and the facts with their sizes, the judge
   * prompt in the trace, and the message of the error a failed run threw
   * (its name stays); the failed test's error then carries no `cause`.
   * `'all'` also replaces what the judge wrote: its reasoning, its raw reply
   * and extracted values, so only verdicts, counts and pass rates remain.
   * Claims and extract descriptions are your own text and always print.
   *
   * @default the enclosing crucible.describe, else testDefaults.redact, else 'none'
   */
  readonly redact?: ResolvableRunOptions['redact'];
  /**
   * The name of the judge config this test is judged with: `'default'` (the
   * top-level `provider` and `model` of the config file) or a name defined
   * under `configs` in the config file. Every `crucible.coherent()` and
   * `crucible.extract()` call of the test goes to that config's provider and
   * model with its own key, `baseUrl` and `meta`, and the failure report
   * names it. A name the config file does not define fails the test with a
   * `config` error.
   *
   * @default the enclosing crucible.describe, else testDefaults.config, else 'default'
   */
  readonly config?: ResolvableRunOptions['config'];
};

export type { RunOptions };
