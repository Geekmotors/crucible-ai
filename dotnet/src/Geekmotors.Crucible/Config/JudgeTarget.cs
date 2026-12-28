using System.Text.Json.Nodes;
using CrucibleAI.Urls;

namespace CrucibleAI.Config;

internal sealed record JudgeTarget(
    ProviderKind Provider,
    string Model,
    JsonObject? Meta,
    HttpUrl? BaseUrl,
    string? ApiKeyEnv,
    RetrySettings? Retry,
    RateLimitSettings? RateLimit);
