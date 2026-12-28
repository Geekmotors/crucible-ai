using CrucibleAI.Providers;

namespace CrucibleAI.Tests.Fakes;

internal sealed class ImmediateBackoff : IRetryBackoff
{
    public TimeSpan Delay(int retry, bool jittered = true) => TimeSpan.Zero;

    public Task WaitAsync(TimeSpan delay, CancellationToken cancellation) => Task.CompletedTask;
}
