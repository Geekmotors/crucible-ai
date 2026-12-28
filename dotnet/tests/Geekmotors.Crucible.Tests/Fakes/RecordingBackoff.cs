using CrucibleAI.Providers;

namespace CrucibleAI.Tests.Fakes;

internal sealed class RecordingBackoff : IRetryBackoff
{
    private readonly ExponentialBackoff _schedule = new(new ManualTimeProvider(), () => 0);

    public List<TimeSpan> Waits { get; } = [];

    public TimeSpan Delay(int retry, bool jittered = true) => _schedule.Delay(retry, jittered);

    public Task WaitAsync(TimeSpan delay, CancellationToken cancellation)
    {
        Waits.Add(delay);
        return Task.CompletedTask;
    }
}
