import { expect } from '@jest/globals';
import { crucible } from 'crucible-ai';
import scenario from './scenario.json' with { type: 'json' };

crucible.it(
  scenario.testName,
  { runs: scenario.runs, threshold: scenario.threshold, config: scenario.config },
  async () => {
    crucible.facts(scenario.state);
    expect(await crucible.coherent(scenario.response, scenario.claim)).toBe(scenario.expected);
  },
);

crucible.describe(scenario.groupName, { config: scenario.config }, () => {
  crucible.it(
    scenario.groupTestName,
    { runs: scenario.runs, threshold: scenario.threshold },
    async () => {
      crucible.facts(scenario.state);
      expect(await crucible.coherent(scenario.response, scenario.claim)).toBe(scenario.expected);
    },
  );
});
