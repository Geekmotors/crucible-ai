type Waiter = {
  readonly admit: () => void;
  readonly refuse: (reason: unknown) => void;
};

class ConcurrencyLimiter {
  private active = 0;
  private readonly waiting: Waiter[] = [];

  constructor(private readonly cap: number = Number.POSITIVE_INFINITY) {}

  run<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) {
      return Promise.reject(signal.reason);
    }
    if (this.active < this.cap) {
      this.active += 1;
      return this.holding(task);
    }
    return this.queued(signal).then(() => this.holding(task));
  }

  private async holding<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private queued(signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        admit: () => {
          signal.removeEventListener('abort', abandon);
          resolve();
        },
        refuse: reject,
      };
      const abandon = (): void => {
        this.waiting.splice(this.waiting.indexOf(waiter), 1);
        waiter.refuse(signal.reason);
      };
      signal.addEventListener('abort', abandon, { once: true });
      this.waiting.push(waiter);
    });
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next === undefined) {
      this.active -= 1;
      return;
    }
    next.admit();
  }
}

export { ConcurrencyLimiter };
