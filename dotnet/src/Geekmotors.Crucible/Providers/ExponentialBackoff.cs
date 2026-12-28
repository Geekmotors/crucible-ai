namespace CrucibleAI.Providers;

internal sealed class ExponentialBackoff(TimeProvider time, Func<double> jitter) : IRetryBackoff
{
    private const double BaseDelayMilliseconds = 250;
    private const double MaxDelayMilliseconds = 30000;
    private const double FixedSpread = 1;

    private static readonly TimeSpan LongestTimer = TimeSpan.FromMilliseconds(uint.MaxValue - 1);

    public ExponentialBackoff()
        : this(TimeProvider.System, Random.Shared.NextDouble)
    {
    }

    public TimeSpan Delay(int retry, bool jittered = true) =>
        TimeSpan.FromMilliseconds(
            Math.Min(MaxDelayMilliseconds, BaseDelayMilliseconds * Math.Pow(2, retry - 1) * (1 + (jittered ? jitter() : FixedSpread))));

    public Task WaitAsync(TimeSpan delay, CancellationToken cancellation) => Task.Delay(delay > LongestTimer ? LongestTimer : delay, time, cancellation);
}
