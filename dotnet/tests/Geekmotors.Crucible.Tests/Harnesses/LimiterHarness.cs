using CrucibleAI.Judging;
using CrucibleAI.Tests.Constants;

namespace CrucibleAI.Tests.Harnesses;

internal sealed class LimiterHarness(int? cap)
{
    private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public ConcurrencyLimiter Limiter { get; } = new(cap);

    public ConcurrencyGauge Gauge { get; } = new();

    public bool Ran { get; private set; }

    public Task<string> HeldAsync(CancellationToken cancellation) =>
        Limiter.RunAsync(
            async () =>
            {
                Gauge.Enter();
                await _release.Task;
                Gauge.Leave();
                return NamedConfigs.Value;
            },
            cancellation);

    public Task<string> MarkedAsync(CancellationToken cancellation) =>
        Limiter.RunAsync(
            () =>
            {
                Ran = true;
                return Task.FromResult(NamedConfigs.Value);
            },
            cancellation);

    public void Release() => _release.SetResult();
}
