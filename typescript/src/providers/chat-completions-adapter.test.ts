import { describe, expect, it } from '@jest/globals';
import { CrucibleError } from '../core/errors.js';
import { Capture } from '../core/test/capture.util.js';
import { ChatAdapterHarness } from './test/chat-adapter-harness.util.js';
import { FakeFetchBoundary } from './test/fetch-boundary.fake.js';
import { RetryAfter } from './test/retry-after.enum.js';
import { TestModel } from './test/test-model.enum.js';
import { UsageFigure } from './test/usage-figure.enum.js';

const RAW_JUDGE_REPLY = ChatAdapterHarness.rawJudgeReply;

describe('ChatCompletionsAdapter invalid usage', () => {
  it('rejects unserializable meta as a usage failure', async () => {
    const boundary = FakeFetchBoundary.respondingWith(
      200,
      FakeFetchBoundary.successEnvelope(RAW_JUDGE_REPLY),
    );
    const error = await Capture.rejection(
      ChatAdapterHarness.adapter(boundary).complete(
        {
          model: TestModel.Generic,
          prompt: ChatAdapterHarness.judgePrompt,
          meta: { big: BigInt(1) as unknown as string },
        },
        new AbortController().signal,
      ),
    );
    expect(error).toBeInstanceOf(CrucibleError);
    expect((error as CrucibleError).kind).toBe('usage');
  });
});

describe('ChatCompletionsAdapter Retry-After', () => {
  it('reports the wait a rate-limited response asks for, in milliseconds', async () => {
    await expect(ChatAdapterHarness.askedWait(RetryAfter.Seconds)).resolves.toBe(
      RetryAfter.Milliseconds,
    );
  });

  it('reports no wait when the response carries no Retry-After', async () => {
    await expect(ChatAdapterHarness.askedWait(undefined)).resolves.toBeUndefined();
  });

  it('reports no wait for a Retry-After that is not a number of seconds', async () => {
    await expect(ChatAdapterHarness.askedWait(RetryAfter.HttpDate)).resolves.toBeUndefined();
  });

  it('reports no wait for an error that is not an HTTP response', () => {
    const adapter = ChatAdapterHarness.adapter(FakeFetchBoundary.respondingWith(200, {}));
    expect(adapter.retryAfterMs(new TypeError('fetch failed'))).toBeUndefined();
  });
});

describe('ChatCompletionsAdapter classification of crucible errors', () => {
  it('respects the retryable flag on infra errors', () => {
    const adapter = ChatAdapterHarness.adapter(FakeFetchBoundary.respondingWith(200, {}));
    expect(adapter.classifyFailure(new CrucibleError('infra', 'm', { retryable: true }))).toBe(
      'retryable',
    );
    expect(adapter.classifyFailure(new CrucibleError('infra', 'm', { retryable: false }))).toBe(
      'fatal',
    );
  });

  it('treats config and usage errors as fatal', () => {
    const adapter = ChatAdapterHarness.adapter(FakeFetchBoundary.respondingWith(200, {}));
    expect(adapter.classifyFailure(new CrucibleError('config', 'm'))).toBe('fatal');
    expect(adapter.classifyFailure(new CrucibleError('usage', 'm'))).toBe('fatal');
  });
});

describe('ChatCompletionsAdapter usage', () => {
  it('reports the served model, tokens and cost of a successful response', async () => {
    const boundary = FakeFetchBoundary.respondingWith(200, {
      ...(FakeFetchBoundary.successEnvelope(RAW_JUDGE_REPLY) as object),
      model: TestModel.Served,
      usage: { total_tokens: UsageFigure.Tokens, cost: UsageFigure.Cost },
    });
    const completion = await ChatAdapterHarness.completion(ChatAdapterHarness.adapter(boundary));
    expect(completion.usage).toEqual({
      model: TestModel.Served,
      tokens: UsageFigure.Tokens,
      cost: UsageFigure.Cost,
    });
  });
});

describe('ChatCompletionsAdapter port contract', () => {
  it('rejects when the signal is already aborted', async () => {
    const boundary = FakeFetchBoundary.respondingWith(
      200,
      FakeFetchBoundary.successEnvelope(RAW_JUDGE_REPLY),
    );
    const controller = new AbortController();
    controller.abort();
    await expect(
      ChatAdapterHarness.adapter(boundary).complete(
        { model: TestModel.Generic, prompt: ChatAdapterHarness.judgePrompt },
        controller.signal,
      ),
    ).rejects.toBeInstanceOf(Error);
  });
});
