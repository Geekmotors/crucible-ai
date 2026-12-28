import { describe, expect, it } from '@jest/globals';
import { Capture } from './test/capture.util.js';
import { ConfigName } from './test/config-name.enum.js';
import type { CrucibleError } from './errors.js';
import { ConfigHarness } from './test/config-harness.util.js';
import { ConfigSchemaHarness } from './test/config-schema-harness.util.js';
import { ApiKey } from '../providers/test/api-key.enum.js';
import { ChatAdapterHarness } from '../providers/test/chat-adapter-harness.util.js';
import { EndpointUrl } from '../providers/test/endpoint-url.enum.js';
import { FakeEnvironment } from '../providers/test/environment.fake.js';
import { FakeFetchBoundary } from '../providers/test/fetch-boundary.fake.js';
import { KeyEnv } from '../providers/test/key-env.enum.js';
import { TestModel } from '../providers/test/test-model.enum.js';
import { RunCount } from './test/run-count.enum.js';
import { ProviderName } from '../providers/test/provider-name.enum.js';

describe('ConfigStore', () => {
  it('memoizes: repeated gets return the same config instance', () => {
    const store = ConfigHarness.store({ provider: 'fake', model: TestModel.Generic });
    expect(store.get()).toBe(store.get());
  });

  it('creates the adapter of the configured provider from the registry', () => {
    const store = ConfigHarness.store({ provider: 'fake', model: TestModel.Generic });
    expect(store.get().provider).toBe(ConfigHarness.fakeAdapter);
  });
});

describe('ConfigStore — named configs', () => {
  const store = ConfigHarness.store({
    provider: 'fake',
    model: TestModel.Generic,
    configs: { [ConfigName.Csam]: { provider: 'fake', model: TestModel.Served } },
  });

  it('judges a test that names a config with that config’s model', () => {
    expect(store.judge(ConfigName.Csam).model).toBe(TestModel.Served);
  });

  it('judges a test that names no config with the top-level model', () => {
    expect(store.judge().model).toBe(TestModel.Generic);
  });

  it('judges a test that names the default config with the top-level model', () => {
    expect(store.judge(ConfigName.Default).model).toBe(TestModel.Generic);
  });

  it('lists the configs a test may name', () => {
    expect(store.configNames()).toEqual([ConfigName.Csam]);
  });

  it('refuses a config name the file does not define as a config error', () => {
    const error = Capture.thrown(() => store.judge(ConfigName.Undefined));
    expect((error as CrucibleError).kind).toBe('config');
  });

  it('reads a named config’s key from the variable that config names', async () => {
    const reply = ChatAdapterHarness.rawJudgeReply;
    const routed = ConfigHarness.builtInStore(
      {
        provider: ProviderName.OpenAi,
        model: TestModel.Generic,
        configs: {
          [ConfigName.Csam]: {
            provider: ProviderName.OpenRouter,
            model: TestModel.Served,
            apiKeyEnv: KeyEnv.Gateway,
          },
        },
      },
      FakeFetchBoundary.serving(EndpointUrl.OpenRouter, ApiKey.Valid, reply),
      new FakeEnvironment({ [KeyEnv.Gateway]: ApiKey.Valid }),
    );
    await expect(ChatAdapterHarness.complete(routed.judge(ConfigName.Csam).provider)).resolves.toBe(
      reply,
    );
  });
});

describe('ConfigStore and the shipped JSON Schema agree on defaults', () => {
  const reply = ChatAdapterHarness.rawJudgeReply;
  const judge = { provider: ProviderName.OpenRouter, model: TestModel.Generic };

  it('a config holding every schema default resolves like one that sets none', () => {
    const explicit = ConfigHarness.builtInStore({ ...ConfigSchemaHarness.defaults(), ...judge });
    expect(ConfigHarness.resolvedSettings(explicit)).toEqual(
      ConfigHarness.resolvedSettings(ConfigHarness.builtInStore(judge)),
    );
  });

  it('schema defaults keep the test timeout growing with runs', () => {
    const runs = { runs: RunCount.Gated };
    const explicit = ConfigHarness.builtInStore({
      ...ConfigSchemaHarness.defaultsWithTestDefaults(runs),
      ...judge,
    });
    expect(ConfigHarness.resolvedSettings(explicit)).toEqual(
      ConfigHarness.resolvedSettings(ConfigHarness.builtInStore({ ...judge, testDefaults: runs })),
    );
  });

  it('the schema default key variable is the one the judge reads', async () => {
    const store = ConfigHarness.builtInStore(
      { ...ConfigSchemaHarness.defaults(), ...judge },
      FakeFetchBoundary.serving(EndpointUrl.OpenRouter, ApiKey.Valid, reply),
      new FakeEnvironment({ [KeyEnv.Default]: ApiKey.Valid }),
    );
    await expect(ChatAdapterHarness.complete(store.get().provider)).resolves.toBe(reply);
  });
});
