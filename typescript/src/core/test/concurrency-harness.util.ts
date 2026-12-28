import { ConcurrencyLimiter } from '../concurrency-limiter.js';
import { Settle } from './settle.util.js';

class ConcurrencyHarness {
  static async peak(limiter: ConcurrencyLimiter, tasks: number): Promise<number> {
    let active = 0;
    let peak = 0;
    const signal = new AbortController().signal;
    await Promise.all(
      Array.from({ length: tasks }, () =>
        limiter.run(async () => {
          active += 1;
          peak = Math.max(peak, active);
          await Settle.pending();
          active -= 1;
        }, signal),
      ),
    );
    return peak;
  }

  static async completed(limiter: ConcurrencyLimiter, tasks: number): Promise<number> {
    const signal = new AbortController().signal;
    const done = await Promise.all(
      Array.from({ length: tasks }, (_, index) => limiter.run(async () => index, signal)),
    );
    return done.length;
  }
}

export { ConcurrencyHarness };
