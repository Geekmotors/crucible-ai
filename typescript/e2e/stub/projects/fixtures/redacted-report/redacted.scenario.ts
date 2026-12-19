import { expect } from '@jest/globals';
import { crucible } from 'crucible-ai';
import scenario from './scenario.json' with { type: 'json' };

crucible.it(scenario.name, async () => {
  await crucible.coherent(scenario.response, scenario.claim, { facts: scenario.fact });
  expect(scenario.response).toBe(scenario.insisted);
});
