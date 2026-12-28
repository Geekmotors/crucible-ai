namespace CrucibleAI.Config;

internal sealed record RetrySettings(int? Attempts, bool? Jitter)
{
    public const int DefaultAttempts = 3;

    public const int MaxAttempts = 10;
}
