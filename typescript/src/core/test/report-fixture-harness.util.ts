import { Aggregator } from '../aggregator.util.js';
import type { JudgeStamp } from '../judge-stamp.js';
import { Measurer } from '../measurer.util.js';
import { Reporter } from '../reporter.util.js';
import type { RedactLevel } from '../redact-level.js';
import type { ReportSettings } from '../report-settings.js';
import type { RunGate } from '../run-options.js';
import type { RunResult } from '../run-result.js';
import { FixtureOutcome } from './fixture-outcome.util.js';
import type { ObservedOutcome } from './fixture-outcome.util.js';
import { NeutralRun } from './neutral-run.util.js';
import type { NeutralRunRecord } from './neutral-run.util.js';

type Ending =
  | { kind: 'verdict' }
  | { kind: 'aborted'; fatalRun: number }
  | { kind: 'expired'; deadlineMs: number };

type MeasureSettings = { gateRuns: number; name?: string };

type RenderInput = RunGate & {
  settings: ReportSettings;
  ending: Ending;
  results: NeutralRunRecord[];
  stamp?: JudgeStamp;
  measure?: MeasureSettings;
  redact?: RedactLevel;
};

class ReportFixtureHarness {
  static render(input: unknown): Promise<ObservedOutcome> {
    const {
      settings,
      runs,
      threshold,
      ending,
      results: records,
      stamp,
      measure,
      redact,
    } = input as RenderInput;
    const reporter = new Reporter(
      () => settings,
      () => stamp,
    );
    const results = records.map((record) => NeutralRun.result(record));
    return FixtureOutcome.rendered(() =>
      ReportFixtureHarness.rendered(
        reporter,
        results,
        { runs, threshold, redact },
        ending,
        measure,
      ),
    );
  }

  private static rendered(
    reporter: Reporter,
    results: RunResult[],
    options: RunGate & { redact?: RedactLevel },
    ending: Ending,
    measure?: MeasureSettings,
  ): string {
    if (ending.kind === 'aborted') {
      return reporter.renderAborted({
        results,
        options,
        fatal: results[ending.fatalRun - 1]?.cause,
      });
    }
    if (ending.kind === 'expired') {
      return reporter.renderExpired({ results, options, deadlineMs: ending.deadlineMs });
    }
    const statuses = results.map((result) => result.status);
    if (measure !== undefined) {
      return reporter.renderMeasured({
        results,
        options,
        measurement: new Measurer().measure(statuses, options.threshold, measure.gateRuns),
        ...measure,
      });
    }
    const tally = new Aggregator().tally(
      results.map((result) => result.status),
      options,
    );
    const summary = { results, tally, options };
    return tally.zone === 'pass' ? reporter.renderPassed(summary) : reporter.renderVerdict(summary);
  }
}

export { ReportFixtureHarness };
