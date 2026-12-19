import { beforeAll, describe, expect, it } from '@jest/globals';
import scenario from './fixtures/redacted-report/scenario.json' with { type: 'json' };
import { ChildProject } from '../../test/child-project.enum.js';
import type { JestOutcome } from '../../test/jest-outcome.js';
import { JestProcess } from '../../test/jest-process.util.js';
import { JudgeKey } from '../../test/judge-key.enum.js';
import { ReportLine } from '../../test/report-line.enum.js';

describe('a failing inference test that redacts everything, traced at debug', () => {
  let outcome: JestOutcome;

  beforeAll(async () => {
    outcome = await JestProcess.run(ChildProject.RedactedReport, {
      [JudgeKey.Variable]: undefined,
    });
  });

  it('fails the Jest run', () => {
    expect(outcome.exitCode).not.toBe(0);
  });

  it('reports the failure of every run', () => {
    expect(outcome.output).toContain(ReportLine.DefaultsGatedFailure);
  });

  it('names the failed claim', () => {
    expect(outcome.output).toContain(scenario.claim);
  });

  it('prints the judged reply nowhere', () => {
    expect(outcome.output).not.toContain(scenario.response);
  });

  it('prints the facts nowhere', () => {
    expect(outcome.output).not.toContain(scenario.fact);
  });

  it('prints the judge reasoning nowhere', () => {
    expect(outcome.output).not.toContain(scenario.reasoning);
  });
});
