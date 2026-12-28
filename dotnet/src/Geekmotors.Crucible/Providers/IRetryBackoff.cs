namespace CrucibleAI.Providers;

internal interface IRetryBackoff
{
    public TimeSpan Delay(int retry, bool jittered = true);

    public Task WaitAsync(TimeSpan delay, CancellationToken cancellation);
}
