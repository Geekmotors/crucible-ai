using CrucibleAI.Tests.Constants;
using CrucibleAI.Tests.Harnesses;

namespace CrucibleAI.Tests.Judging;

public sealed class ConcurrencyLimiterTests
{
    [Fact(Timeout = TestLimits.HangGuardMs)]
    public async Task NoMoreCallsThanTheCapRunAtOnce()
    {
        var harness = new LimiterHarness(NamedConfigs.Cap);
        var calls = Enumerable.Range(0, NamedConfigs.OverCap).Select(_ => harness.HeldAsync(TestContext.Current.CancellationToken)).ToArray();

        harness.Release();
        await Task.WhenAll(calls).WaitAsync(TestContext.Current.CancellationToken);

        Assert.Equal(NamedConfigs.Cap, harness.Gauge.Most);
    }

    [Fact(Timeout = TestLimits.HangGuardMs)]
    public async Task WithoutACapEveryCallRunsAtOnce()
    {
        var harness = new LimiterHarness(null);
        var calls = Enumerable.Range(0, NamedConfigs.OverCap).Select(_ => harness.HeldAsync(TestContext.Current.CancellationToken)).ToArray();
        var most = harness.Gauge.Most;

        harness.Release();
        await Task.WhenAll(calls).WaitAsync(TestContext.Current.CancellationToken);

        Assert.Equal(NamedConfigs.OverCap, most);
    }

    [Fact(Timeout = TestLimits.HangGuardMs)]
    public async Task ACallCancelledWhileQueuedNeverRuns()
    {
        var harness = new LimiterHarness(NamedConfigs.OneAtATime);
        using var cancellation = new CancellationTokenSource();
        var holder = harness.HeldAsync(TestContext.Current.CancellationToken);
        var queued = harness.MarkedAsync(cancellation.Token);

        await cancellation.CancelAsync();
        await Record.ExceptionAsync(() => queued);
        harness.Release();
        await holder.WaitAsync(TestContext.Current.CancellationToken);

        Assert.False(harness.Ran);
    }

    [Fact(Timeout = TestLimits.HangGuardMs)]
    public async Task ACallCancelledWhileQueuedEndsAsACancellation()
    {
        var harness = new LimiterHarness(NamedConfigs.OneAtATime);
        using var cancellation = new CancellationTokenSource();
        _ = harness.HeldAsync(TestContext.Current.CancellationToken);
        var queued = harness.MarkedAsync(cancellation.Token);

        await cancellation.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => queued.WaitAsync(TestContext.Current.CancellationToken));
    }

    [Fact(Timeout = TestLimits.HangGuardMs)]
    public async Task ACancelledQueuedCallGivesItsPlaceToTheNext()
    {
        var harness = new LimiterHarness(NamedConfigs.OneAtATime);
        using var cancellation = new CancellationTokenSource();
        var holder = harness.HeldAsync(TestContext.Current.CancellationToken);
        var cancelled = harness.MarkedAsync(cancellation.Token);
        var next = harness.MarkedAsync(TestContext.Current.CancellationToken);

        await cancellation.CancelAsync();
        await Record.ExceptionAsync(() => cancelled);
        harness.Release();
        await holder.WaitAsync(TestContext.Current.CancellationToken);

        Assert.Equal(NamedConfigs.Value, await next.WaitAsync(TestContext.Current.CancellationToken));
    }
}
