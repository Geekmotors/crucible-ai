import type { Completion, FailureClass, ProviderAdapter } from '../../providers/types.js';

class ThrottledAdapter implements ProviderAdapter {
  name = 'throttled';
  envVar = 'THROTTLED_API_KEY';
  private throttled = false;

  constructor(
    private askedWaitMs: number | undefined,
    private reply: string,
  ) {}

  complete(): Promise<Completion> {
    if (!this.throttled) {
      this.throttled = true;
      return Promise.reject(new Error('rate limited'));
    }
    return Promise.resolve({ reply: this.reply, usage: {} });
  }

  classifyFailure(): FailureClass {
    return 'retryable';
  }

  retryAfterMs(): number | undefined {
    return this.askedWaitMs;
  }
}

export { ThrottledAdapter };
