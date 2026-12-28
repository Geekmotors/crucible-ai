import { ChatCompletionsAdapter } from '../chat-completions-adapter.js';
import type { ChatEndpoint } from '../chat-completions-adapter.js';
import type { Completion, ProviderAdapter } from '../types.js';
import { ApiKey } from './api-key.enum.js';
import { BaseUrl } from './base-url.enum.js';
import { FakeEnvironment } from './environment.fake.js';
import { FakeFetchBoundary } from './fetch-boundary.fake.js';
import { KeyEnv } from './key-env.enum.js';
import { TestModel } from './test-model.enum.js';

class ChatAdapterHarness {
  static judgePrompt = 'judge this';
  static rawJudgeReply = '  {"verdict": true, "reasoning": "state and response agree"}\n';

  static keyedEndpoint: ChatEndpoint = {
    name: 'test-endpoint',
    baseUrl: BaseUrl.Gateway,
    keyEnvVar: KeyEnv.Gateway,
    keyRequired: true,
    keyOwner: 'test endpoint',
  };

  static keyedEnvironment(): FakeEnvironment {
    return new FakeEnvironment({ [KeyEnv.Gateway]: ApiKey.Valid });
  }

  static adapter(
    boundary: FakeFetchBoundary,
    environment: FakeEnvironment = ChatAdapterHarness.keyedEnvironment(),
    endpoint: ChatEndpoint = ChatAdapterHarness.keyedEndpoint,
  ): ChatCompletionsAdapter {
    return new ChatCompletionsAdapter(endpoint, boundary.fetchLike, environment.read);
  }

  static completion(adapter: ProviderAdapter): Promise<Completion> {
    return adapter.complete(
      { model: TestModel.Generic, prompt: ChatAdapterHarness.judgePrompt },
      new AbortController().signal,
    );
  }

  static async askedWait(retryAfter: string | undefined): Promise<number | undefined> {
    const adapter = ChatAdapterHarness.adapter(FakeFetchBoundary.rateLimited(retryAfter));
    try {
      await ChatAdapterHarness.completion(adapter);
    } catch (error) {
      return adapter.retryAfterMs(error);
    }
    throw new Error('expected the rate-limited completion to reject');
  }

  static async complete(adapter: ProviderAdapter): Promise<string> {
    return (await ChatAdapterHarness.completion(adapter)).reply;
  }
}

export { ChatAdapterHarness };
