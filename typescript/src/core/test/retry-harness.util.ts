import type { CompletionRequest, ProviderAdapter } from '../../providers/types.js';
import { TestModel } from '../../providers/test/test-model.enum.js';
import { RetryingCompleter } from '../retry.js';
import type { RetrySettings } from '../judge-limits.js';
import { TraceReporter } from '../trace-reporter.js';
import { Capture } from './capture.util.js';
import { SleepRecorder } from './sleep-recorder.fake.js';
import { TraceHarness } from './trace-harness.util.js';

class RetryHarness {
  static request: CompletionRequest = { model: TestModel.Generic, prompt: 'p' };

  static async run(
    adapter: ProviderAdapter,
    recorder: SleepRecorder = new SleepRecorder(),
  ): Promise<string> {
    const completion = await new RetryingCompleter(new TraceReporter(), recorder.sleep).complete(
      adapter,
      RetryHarness.request,
      new AbortController().signal,
    );
    return completion.reply;
  }

  static async runWith(
    adapter: ProviderAdapter,
    retry: RetrySettings,
    recorder: SleepRecorder = new SleepRecorder(),
  ): Promise<string> {
    const completion = await new RetryingCompleter(new TraceReporter(), recorder.sleep).complete(
      adapter,
      RetryHarness.request,
      new AbortController().signal,
      retry,
    );
    return completion.reply;
  }

  static async tracedOutput(adapter: ProviderAdapter, traced: TraceHarness): Promise<string> {
    await new RetryingCompleter(traced.trace(), new SleepRecorder().sleep)
      .complete(adapter, RetryHarness.request, new AbortController().signal)
      .catch(() => undefined);
    return traced.output.text;
  }

  static failure(adapter: ProviderAdapter): Promise<unknown> {
    return Capture.rejection(RetryHarness.run(adapter));
  }
}

export { RetryHarness };
