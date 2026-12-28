import type { Completion, CompletionRequest, ProviderAdapter } from '../providers/types.js';
import { CrucibleError } from './errors.js';
import type { RetrySettings } from './judge-limits.js';
import { TimeBudget } from './time-budget.util.js';
import { TraceReporter } from './trace-reporter.js';

type Sleep = (ms: number, signal: AbortSignal) => Promise<void>;

type BackoffPolicy = {
  readonly baseDelayMs?: number;
  readonly jitter?: () => number;
};

class RetryingCompleter {
  private readonly baseDelayMs: number;
  private readonly jitter: () => number;

  private static readonly DEFAULT_ATTEMPTS = 3;
  private static readonly FIXED_SPREAD = 1;
  private static readonly MAX_DELAY_MS = 30000;

  private static defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const wake = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', wake);
        resolve();
      };
      const timer = setTimeout(wake, Math.min(ms, TimeBudget.TIMER_MAX_MS));
      signal.addEventListener('abort', wake, { once: true });
    });
  }

  constructor(
    private readonly trace: TraceReporter = new TraceReporter(),
    private readonly sleep: Sleep = RetryingCompleter.defaultSleep,
    backoff: BackoffPolicy = {},
  ) {
    this.baseDelayMs = Math.max(1, backoff.baseDelayMs ?? 250);
    this.jitter = backoff.jitter ?? Math.random;
  }

  async complete(
    adapter: ProviderAdapter,
    request: CompletionRequest,
    signal: AbortSignal,
    retry: RetrySettings = {},
  ): Promise<Completion> {
    const attempts = retry.attempts ?? RetryingCompleter.DEFAULT_ATTEMPTS;
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      this.throwIfAborted(signal);
      try {
        this.trace.providerRequest(adapter.name, request, attempt);
        const completion = await adapter.complete(request, signal);
        this.trace.providerResponse(attempt, completion.reply);
        return completion;
      } catch (error) {
        if (signal.aborted) {
          this.trace.providerFailure(attempt, error, { next: 'aborted' });
          throw error;
        }
        lastError = this.rethrowUnlessRetryable(adapter, error, attempt);
        if (attempt < attempts) {
          const delayMs =
            adapter.retryAfterMs?.(error) ?? this.delayForRetry(attempt, retry.jitter !== false);
          this.trace.providerFailure(attempt, error, { next: 'retry', delayMs });
          await this.sleep(delayMs, signal);
        } else {
          this.trace.providerFailure(attempt, error, { next: 'exhausted' });
        }
      }
    }
    throw new CrucibleError(
      'infra',
      `Provider "${adapter.name}" kept failing after ${attempts} attempt(s).`,
      { retryable: true, cause: lastError },
    );
  }

  private throwIfAborted(signal: AbortSignal): void {
    if (signal.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error('aborted');
    }
  }

  private rethrowUnlessRetryable(
    adapter: ProviderAdapter,
    error: unknown,
    attempt: number,
  ): unknown {
    if (error instanceof CrucibleError) {
      if (error.kind === 'infra' && error.retryable === true) {
        return error;
      }
      this.trace.providerFailure(attempt, error, { next: 'fatal' });
      throw error;
    }
    if (adapter.classifyFailure(error) === 'fatal') {
      this.trace.providerFailure(attempt, error, { next: 'fatal' });
      throw new CrucibleError('infra', `Provider "${adapter.name}" failed fatally.`, {
        retryable: false,
        cause: error,
      });
    }
    return error;
  }

  private delayForRetry(retryNumber: number, jittered: boolean): number {
    const spread = jittered ? this.jitter() : RetryingCompleter.FIXED_SPREAD;
    const delayMs = this.baseDelayMs * 2 ** (retryNumber - 1) * (1 + spread);
    return Math.min(RetryingCompleter.MAX_DELAY_MS, Math.max(0, delayMs));
  }
}

export { RetryingCompleter };
export type { BackoffPolicy, Sleep };
