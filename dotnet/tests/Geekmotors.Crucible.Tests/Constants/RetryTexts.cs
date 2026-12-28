namespace CrucibleAI.Tests.Constants;

internal static class RetryTexts
{
    public const string FiveAttemptsConfig = """{ "provider": "openrouter", "model": "judge-model", "retry": { "attempts": 5 } }""";
    public const string OneAttemptConfig = """{ "provider": "openrouter", "model": "judge-model", "retry": { "attempts": 1 } }""";
    public const string NoJitterConfig = """{ "provider": "openrouter", "model": "judge-model", "retry": { "jitter": false } }""";
    public const int ServerError = 500;
    public const int TooManyRequests = 429;
    public const string RetryAfterSeconds = "7";
    public const string RetryAfterHttpDate = "Wed, 21 Oct 2026 07:28:00 GMT";
    public const int FarRetry = 20;
    public static readonly TimeSpan AskedWait = TimeSpan.FromSeconds(7);
    public static readonly TimeSpan FirstFixedWait = TimeSpan.FromMilliseconds(500);
    public static readonly TimeSpan SecondFixedWait = TimeSpan.FromMilliseconds(1000);
    public static readonly TimeSpan FirstWaitWithoutSpread = TimeSpan.FromMilliseconds(250);
    public static readonly TimeSpan LongestAskedWait = TimeSpan.FromSeconds(999999999);
    public static readonly TimeSpan LongestWait = TimeSpan.FromSeconds(30);
}
