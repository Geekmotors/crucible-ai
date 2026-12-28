import { describe, expect, it } from '@jest/globals';
import { ConcurrencyLimiter } from './concurrency-limiter.js';
import { Capture } from './test/capture.util.js';
import { ConcurrencyCap } from './test/concurrency-cap.enum.js';
import { ConcurrencyHarness } from './test/concurrency-harness.util.js';

describe('ConcurrencyLimiter', () => {
  it('never runs more tasks at once than its cap', async () => {
    await expect(
      ConcurrencyHarness.peak(new ConcurrencyLimiter(ConcurrencyCap.Few), ConcurrencyCap.Tasks),
    ).resolves.toBe(ConcurrencyCap.Few);
  });

  it('runs one task at a time at a cap of 1', async () => {
    await expect(
      ConcurrencyHarness.peak(new ConcurrencyLimiter(ConcurrencyCap.One), ConcurrencyCap.Tasks),
    ).resolves.toBe(ConcurrencyCap.One);
  });

  it('runs every task at once without a cap', async () => {
    await expect(
      ConcurrencyHarness.peak(new ConcurrencyLimiter(), ConcurrencyCap.Tasks),
    ).resolves.toBe(ConcurrencyCap.Tasks);
  });

  it('runs every queued task in the end', async () => {
    await expect(
      ConcurrencyHarness.completed(
        new ConcurrencyLimiter(ConcurrencyCap.One),
        ConcurrencyCap.Tasks,
      ),
    ).resolves.toBe(ConcurrencyCap.Tasks);
  });

  it('frees the slot of a task that failed', async () => {
    const limiter = new ConcurrencyLimiter(ConcurrencyCap.One);
    const signal = new AbortController().signal;
    await Capture.rejection(limiter.run(() => Promise.reject(new Error('task failed')), signal));
    await expect(limiter.run(async () => 'next', signal)).resolves.toBe('next');
  });

  it('rejects a queued task whose caller aborted, without running it', async () => {
    const limiter = new ConcurrencyLimiter(ConcurrencyCap.One);
    const reason = new Error('caller gave up');
    const controller = new AbortController();
    let release = (): void => {};
    const holder = limiter.run(
      () => new Promise<void>((resolve) => (release = resolve)),
      new AbortController().signal,
    );
    const queued = limiter.run(async () => 'ran', controller.signal);
    controller.abort(reason);
    await expect(queued).rejects.toBe(reason);
    release();
    await holder;
  });

  it('hands the slot of an aborted queued task to the next one', async () => {
    const limiter = new ConcurrencyLimiter(ConcurrencyCap.One);
    const controller = new AbortController();
    const live = new AbortController().signal;
    let release = (): void => {};
    const holder = limiter.run(() => new Promise<void>((resolve) => (release = resolve)), live);
    const abandoned = Capture.rejection(limiter.run(async () => 'ran', controller.signal));
    const next = limiter.run(async () => 'next', live);
    controller.abort(new Error('caller gave up'));
    release();
    await holder;
    await abandoned;
    await expect(next).resolves.toBe('next');
  });
});
