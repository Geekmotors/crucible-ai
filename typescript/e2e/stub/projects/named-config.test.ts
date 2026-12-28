import { beforeAll, describe, expect, it } from '@jest/globals';
import { ChildProject } from '../../test/child-project.enum.js';
import type { JestOutcome } from '../../test/jest-outcome.js';
import { JestProcess } from '../../test/jest-process.util.js';
import { JudgeKey } from '../../test/judge-key.enum.js';
import { ReportLine } from '../../test/report-line.enum.js';
import { TraceLine } from '../../test/trace-line.enum.js';
import { VerbosityOverride } from '../../test/verbosity-override.enum.js';

describe('tests judged with a named config while the default config is unreachable', () => {
  let outcome: JestOutcome;

  beforeAll(async () => {
    outcome = await JestProcess.run(ChildProject.NamedConfig, {
      CRUCIBLE_VERBOSE: VerbosityOverride.Debug,
      [JudgeKey.Variable]: undefined,
    });
  });

  it('passes the test that names the config and the test whose group names it', () => {
    expect(outcome.exitCode).toBe(0);
  });

  it('sends the judge calls to the named config’s model', () => {
    expect(outcome.output).toContain(TraceLine.NamedConfigProviderRequest);
  });

  it('stamps the report with the named config’s judge', () => {
    expect(outcome.output).toContain(ReportLine.NamedConfigJudgeStamp);
  });
});
