using System.Text.Json.Nodes;
using CrucibleAI.Options;
using CrucibleAI.Urls;

namespace CrucibleAI.Config;

internal sealed record JudgeConfig(
    ProviderKind Provider,
    string Model,
    JsonObject? Meta,
    Verbosity Verbosity,
    RunOptions TestDefaults,
    JsonObject TestDefaultsNode,
    int ExcerptChars,
    HttpUrl? BaseUrl,
    string? ApiKeyEnv,
    Invocation Invocation,
    RetrySettings? Retry = null,
    RateLimitSettings? RateLimit = null,
    IReadOnlyDictionary<string, JudgeTarget>? Configs = null)
{
    public const string DefaultName = "default";

    public JudgeTarget Judge => new(Provider, Model, Meta, BaseUrl, ApiKeyEnv, Retry, RateLimit);

    public RunSettings Run => new(Verbosity, TestDefaults, TestDefaultsNode, ExcerptChars, Invocation, Configs);
}
