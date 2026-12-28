using System.Text.Json.Nodes;
using CrucibleAI.Json;
using CrucibleAI.Options;
using CrucibleAI.Providers;
using CrucibleAI.Text;
using CrucibleAI.Urls;

namespace CrucibleAI.Config;

internal sealed class ConfigLoader(ConfigFileLocator files, IEnvironment environment)
{
    public const string VerbosityVariable = "CRUCIBLE_VERBOSE";
    public const string ModeVariable = "CRUCIBLE_MODE";
    public const string MeasureRunsVariable = "CRUCIBLE_MEASURE_RUNS";

    private const string MeasureMode = "measure";
    private const int MaxMeasureRuns = 1000;

    private const string JsonFileName = "crucible.config.json";
    private const string JsoncFileName = "crucible.config.jsonc";
    private const string ProviderField = "provider";
    private const string ModelField = "model";
    private const string MetaField = "meta";
    private const string VerbosityField = "verbosity";
    private const string TestDefaultsField = "testDefaults";
    private const string ExcerptCharsField = "excerptChars";
    private const string BaseUrlField = "baseUrl";
    private const string ApiKeyEnvField = "apiKeyEnv";
    private const string RetryField = "retry";
    private const string RateLimitField = "rateLimit";
    private const string ConfigsField = "configs";
    private const string AttemptsField = "attempts";
    private const string JitterField = "jitter";
    private const string MaxConcurrencyField = "maxConcurrency";
    private const string SchemaField = "$schema";
    private const string TopLevel = "the config file";
    private const int DefaultExcerptChars = 500;

    private static readonly string[] FileNames = [JsonFileName, JsoncFileName];

    private static readonly string[] JudgeFields =
    [
        ProviderField, ModelField, BaseUrlField, ApiKeyEnvField, MetaField, RetryField, RateLimitField,
    ];

    private static readonly string[] EndpointFields = [BaseUrlField, ApiKeyEnvField];

    private static readonly string[] MergedFields = [RetryField, RateLimitField];

    private static readonly string[] RetryFields = [AttemptsField, JitterField];

    private static readonly string[] RateLimitFields = [MaxConcurrencyField];

    private static readonly string[] KnownFields =
    [
        ProviderField, ModelField, MetaField, VerbosityField, TestDefaultsField, ExcerptCharsField, BaseUrlField, ApiKeyEnvField,
        RetryField, RateLimitField, ConfigsField, SchemaField,
    ];

    private static readonly HashSet<string> KeyLikeFields = new(StringComparer.Ordinal)
    {
        "apikey", "api_key", "key", "token", "secret", "authorization",
    };

    private static readonly Dictionary<string, ProviderKind> Providers = new(StringComparer.Ordinal)
    {
        ["openrouter"] = ProviderKind.OpenRouter,
        ["openai"] = ProviderKind.OpenAi,
        ["openai-compatible"] = ProviderKind.OpenAiCompatible,
    };

    private static readonly Dictionary<string, Verbosity> Levels = new(StringComparer.Ordinal)
    {
        ["default"] = Verbosity.Default,
        ["full"] = Verbosity.Full,
        ["debug"] = Verbosity.Debug,
    };

    private readonly JsoncReader _reader = new();

    public static IReadOnlyList<string> Fields => KnownFields;

    public static IEnumerable<string> ProviderNames => Providers.Keys;
    private readonly HttpUrlParser _urls = new();
    private readonly RunOptionsReader _runOptions = new(new RunOptionsValidator());

    public ConfigLoader()
        : this(new ConfigFileLocator(), new ProcessEnvironment())
    {
    }

    public JudgeConfig Load()
    {
        var root = Root(ReadFile() ?? throw Missing());
        RejectKeyLikeFields(root, TopLevel);
        RejectUnknownFields(root, KnownFields, TopLevel);
        var judge = Judge(root, TopLevel);
        var configs = Configs(root);
        var run = Run(root);
        return new JudgeConfig(
            judge.Provider,
            judge.Model,
            judge.Meta,
            run.Verbosity,
            run.TestDefaults,
            run.TestDefaultsNode,
            run.ExcerptChars,
            judge.BaseUrl,
            judge.ApiKeyEnv,
            run.Invocation,
            judge.Retry,
            judge.RateLimit,
            configs);
    }

    public RunSettings LoadRunSettings(IWarningSink warnings)
    {
        var root = ReadFile() is { } text ? Root(text) : [];
        RejectKeyLikeFields(root, TopLevel);
        RejectUnknownFields(root, KnownFields, TopLevel);
        var ignored = JudgeFields.Where(root.ContainsKey).ToArray();
        var configs = Configs(root);
        if (ignored.Length > 0)
        {
            warnings.Write(
                $"Crucible: the judge is the IChatClient passed to Crucible.UseJudge, so {string.Join(", ", ignored)} "
                + (configs is { Count: > 0 }
                    ? "at the top level of the config file do not set the default judge; they only fill what a named config under "
                      + "\"configs\" leaves out."
                    : "in the config file are ignored. Remove them to silence this warning."));
        }
        return Run(root) with { Configs = configs };
    }

    private JudgeTarget Judge(JsonObject source, string where)
    {
        var providerName = RequireName(source, ProviderField, where);
        var baseUrl = OptionalBaseUrl(source, where);
        var apiKeyEnv = OptionalApiKeyEnv(source, where);
        var provider = RequireProvider(providerName, baseUrl, where);
        var model = RequireName(source, ModelField, where);
        var meta = OptionalMeta(source, where);
        return new JudgeTarget(provider, model, meta, baseUrl, apiKeyEnv, OptionalRetry(source, where), OptionalRateLimit(source, where));
    }

    private Dictionary<string, JudgeTarget>? Configs(JsonObject root)
    {
        if (!root.TryGetPropertyValue(ConfigsField, out var node))
        {
            return null;
        }
        if (node is not JsonObject entries)
        {
            throw Failure(
                "\"configs\" in the config file must be an object of named configs when present, "
                + "e.g. { \"strict-content\": { \"provider\": \"...\", \"model\": \"...\" } }.");
        }
        var configs = new Dictionary<string, JudgeTarget>(StringComparer.Ordinal);
        foreach (var (name, entry) in entries)
        {
            configs[name] = Named(name, entry, root);
        }
        return configs;
    }

    private JudgeTarget Named(string name, JsonNode? entry, JsonObject root)
    {
        if (EcmaScriptTrim.Trim(name).Length == 0)
        {
            throw Failure("A config name under \"configs\" in the config file must not be empty.");
        }
        if (string.Equals(name, JudgeConfig.DefaultName, StringComparison.Ordinal))
        {
            throw Failure(
                $"\"configs\" in the config file must not define \"{JudgeConfig.DefaultName}\": the top-level provider and model "
                + "are the default config. Rename it.");
        }
        var where = $"config \"{name}\" of the config file";
        if (entry is not JsonObject own)
        {
            throw Failure($"The {where} must be an object; it sets only what differs from the top level.");
        }
        RejectKeyLikeFields(own, where);
        RejectUnknownFields(own, JudgeFields, where);
        return Judge(Inherited(own, root), where);
    }

    private static JsonObject Inherited(JsonObject own, JsonObject root)
    {
        var ownEndpoint = own.ContainsKey(ProviderField);
        var merged = new JsonObject();
        foreach (var field in JudgeFields.Where(field => !(ownEndpoint && EndpointFields.Contains(field, StringComparer.Ordinal))))
        {
            if (root.TryGetPropertyValue(field, out var inherited))
            {
                merged[field] = inherited?.DeepClone();
            }
        }
        foreach (var (field, value) in own)
        {
            merged[field] = MergedFields.Contains(field, StringComparer.Ordinal) && value is JsonObject members && root[field] is JsonObject outer
                ? Overlaid(outer, members)
                : value?.DeepClone();
        }
        return merged;
    }

    private static JsonObject Overlaid(JsonObject outer, JsonObject inner)
    {
        var overlaid = (JsonObject)outer.DeepClone();
        foreach (var (member, value) in inner)
        {
            overlaid[member] = value?.DeepClone();
        }
        return overlaid;
    }

    private static RetrySettings? OptionalRetry(JsonObject source, string where)
    {
        if (Settings(source, RetryField, RetryFields, where) is not { } retry)
        {
            return null;
        }
        int? attempts = null;
        if (retry.TryGetPropertyValue(AttemptsField, out var attemptsNode))
        {
            attempts = Whole(attemptsNode) is { } count and >= 1 and <= RetrySettings.MaxAttempts
                ? (int)count
                : throw Failure(
                    $"\"retry.attempts\" in {where} must be an integer from 1 to "
                    + $"{RetrySettings.MaxAttempts.ToString(System.Globalization.CultureInfo.InvariantCulture)} "
                    + "(1 means a failed judge request is not retried).");
        }
        bool? jitter = null;
        if (retry.TryGetPropertyValue(JitterField, out var jitterNode))
        {
            jitter = jitterNode is JsonValue value && value.TryGetValue<bool>(out var flag)
                ? flag
                : throw Failure($"\"retry.jitter\" in {where} must be true or false.");
        }
        return new RetrySettings(attempts, jitter);
    }

    private static RateLimitSettings? OptionalRateLimit(JsonObject source, string where)
    {
        if (Settings(source, RateLimitField, RateLimitFields, where) is not { } rateLimit)
        {
            return null;
        }
        if (!rateLimit.TryGetPropertyValue(MaxConcurrencyField, out var node))
        {
            return new RateLimitSettings(null);
        }
        return Whole(node) is { } cap and >= 1 and <= int.MaxValue
            ? new RateLimitSettings((int)cap)
            : throw Failure($"\"rateLimit.maxConcurrency\" in {where} must be an integer of at least 1.");
    }

    private static JsonObject? Settings(JsonObject source, string field, string[] allowed, string where)
    {
        if (!source.TryGetPropertyValue(field, out var node))
        {
            return null;
        }
        if (node is not JsonObject settings)
        {
            throw Failure($"\"{field}\" in {where} must be an object with {string.Join(", ", allowed)} when present.");
        }
        RejectUnknownFields(settings, allowed, $"\"{field}\" in {where}");
        return settings;
    }

    private static double? Whole(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<double>(out var number) && Math.Floor(number) == number ? number : null;

    private RunSettings Run(JsonObject root)
    {
        var verbosity = EffectiveVerbosity(root);
        var testDefaults = root.TryGetPropertyValue(TestDefaultsField, out var defaults)
            ? _runOptions.Read(defaults, RunOptionsSource.Config)
            : new RunOptions();
        var testDefaultsNode = defaults as JsonObject ?? [];
        var excerptChars = ExcerptChars(root);
        return new RunSettings(verbosity, testDefaults, testDefaultsNode, excerptChars, ReadInvocation());
    }

    private Invocation ReadInvocation()
    {
        var mode = environment.Get(ModeVariable);
        var measure = !string.IsNullOrEmpty(mode);
        if (measure && !string.Equals(mode, MeasureMode, StringComparison.Ordinal))
        {
            throw CrucibleException.Usage($"Invalid {ModeVariable}. Set it to \"{MeasureMode}\" or leave it empty.");
        }
        var runs = environment.Get(MeasureRunsVariable);
        return new Invocation(measure, string.IsNullOrEmpty(runs) ? null : MeasureRuns(runs));
    }

    private static int MeasureRuns(string text)
    {
        var digitsOnly = text.Length is >= 1 and <= 4 && text[0] != '0' && text.All(character => character is >= '0' and <= '9');
        if (digitsOnly && int.Parse(text, System.Globalization.CultureInfo.InvariantCulture) is var runs and <= MaxMeasureRuns)
        {
            return runs;
        }
        throw CrucibleException.Usage(
            $"Invalid {MeasureRunsVariable}. Set it to a whole number from 1 to {MaxMeasureRuns.ToString(System.Globalization.CultureInfo.InvariantCulture)}.");
    }

    private string? ReadFile()
    {
        var reads = FileNames.Select(name => (Name: name, Read: files.Read(name))).ToList();
        if (reads.FirstOrDefault(entry => entry.Read.State == ConfigFileState.Unreadable) is { Name: { } unreadable })
        {
            throw Failure($"Could not read {files.Location(unreadable)}.");
        }
        var found = reads.Where(entry => entry.Read.State == ConfigFileState.Found).ToList();
        return found.Count switch
        {
            0 => null,
            1 => found[0].Read.Text,
            _ => throw Failure($"Found both {files.Location(JsonFileName)} and {JsoncFileName}. Keep one and delete the other."),
        };
    }

    private CrucibleException Missing() =>
        Failure(
            $"Could not find {JsonFileName} or {JsoncFileName} in {files.Folder} (the working directory, the test output "
            + "folder under xUnit). Create either file with at least { \"provider\": \"...\", \"model\": \"...\" } beside "
            + "the test project's .csproj: Geekmotors.Crucible.Xunit copies it to the output folder on build. "
            + "Or pass an IChatClient to Crucible.UseJudge.");

    private JsonObject Root(string text) =>
        _reader.Read(text) as JsonObject ?? throw Failure("The config file must contain a single JSON object at the root.");

    private static void RejectKeyLikeFields(JsonObject root, string where)
    {
        if (root.Select(member => member.Key).FirstOrDefault(name => KeyLikeFields.Contains(name.ToLowerInvariant())) is { } keyLike)
        {
            throw Failure(
                $"{Sentence(where)} must never contain API keys: remove \"{keyLike}\" and set the key in the environment variable "
                + "\"apiKeyEnv\" names (default CRUCIBLE_JUDGE_KEY) instead.");
        }
    }

    private static void RejectUnknownFields(JsonObject root, string[] allowed, string where)
    {
        if (root.Select(member => member.Key).FirstOrDefault(name => !allowed.Contains(name, StringComparer.Ordinal)) is { } unknown)
        {
            throw Failure($"Unknown field \"{unknown}\" in {where}. Allowed fields: {string.Join(", ", allowed)}.");
        }
    }

    private static string Sentence(string where) => string.Concat(where[..1].ToUpperInvariant(), where.AsSpan(1));

    private static string RequireName(JsonObject root, string field, string where) =>
        root.TryGetPropertyValue(field, out var node) && Text(node) is { } text && EcmaScriptTrim.Trim(text).Length > 0
            ? text
            : throw Failure($"\"{field}\" in {where} must be a non-empty string.");

    private HttpUrl? OptionalBaseUrl(JsonObject root, string where)
    {
        if (!root.TryGetPropertyValue(BaseUrlField, out var node))
        {
            return null;
        }
        if (Text(node) is { } text && text.IndexOfAny(['?', '#']) < 0 && _urls.Parse(text) is { HasCredentials: false } url)
        {
            return url;
        }
        throw Failure(
            $"\"baseUrl\" in {where} must be an http or https URL without credentials, query or fragment, "
            + "e.g. \"http://localhost:11434/v1\".");
    }

    private static string? OptionalApiKeyEnv(JsonObject root, string where)
    {
        if (!root.TryGetPropertyValue(ApiKeyEnvField, out var node))
        {
            return null;
        }
        return Text(node) is { } name && IsVariableName(name)
            ? name
            : throw Failure(
                $"\"apiKeyEnv\" in {where} must be the name of an environment variable "
                + "(letters, digits and underscores, not starting with a digit), never the key itself.");
    }

    private static bool IsVariableName(string name) =>
        name.Length > 0
        && (char.IsAsciiLetter(name[0]) || name[0] == '_')
        && name.All(unit => char.IsAsciiLetterOrDigit(unit) || unit == '_');

    private static ProviderKind RequireProvider(string name, HttpUrl? baseUrl, string where)
    {
        if (!Providers.TryGetValue(name, out var provider))
        {
            throw Failure($"Unknown provider \"{name}\". Supported providers: {string.Join(", ", Providers.Keys)}.");
        }
        if (provider == ProviderKind.OpenAiCompatible && baseUrl is null)
        {
            throw Failure($"The \"openai-compatible\" provider needs \"baseUrl\" in {where}.");
        }
        if (provider != ProviderKind.OpenAiCompatible && baseUrl is not null)
        {
            throw Failure($"The \"{name}\" provider takes no \"baseUrl\"; remove it from {where}.");
        }
        return provider;
    }

    private static JsonObject? OptionalMeta(JsonObject root, string where)
    {
        if (!root.TryGetPropertyValue(MetaField, out var node))
        {
            return null;
        }
        return node as JsonObject ?? throw Failure($"\"meta\" in {where} must be an object when present.");
    }

    private Verbosity EffectiveVerbosity(JsonObject root)
    {
        var configured = Verbosity.Default;
        if (root.TryGetPropertyValue(VerbosityField, out var node))
        {
            configured = Text(node) is { } name && Levels.TryGetValue(name, out var level)
                ? level
                : throw Failure($"\"verbosity\" in the config file must be one of {string.Join(", ", Levels.Keys)}.");
        }
        var overridden = environment.Get(VerbosityVariable);
        if (string.IsNullOrEmpty(overridden))
        {
            return configured;
        }
        return Levels.TryGetValue(overridden, out var chosen)
            ? chosen
            : throw CrucibleException.Usage(
                $"Invalid verbosity in the {VerbosityVariable} environment variable. Valid levels: {string.Join(", ", Levels.Keys)}.");
    }

    private static int ExcerptChars(JsonObject root)
    {
        if (!root.TryGetPropertyValue(ExcerptCharsField, out var node))
        {
            return DefaultExcerptChars;
        }
        if (node is JsonValue value && value.TryGetValue<double>(out var number)
            && Math.Floor(number) == number && number >= 1 && number <= int.MaxValue)
        {
            return (int)number;
        }
        throw Failure("\"excerptChars\" in the config file must be an integer of at least 1.");
    }

    private static string? Text(JsonNode? node) => node is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;

    private static CrucibleException Failure(string message) => CrucibleException.Config(message);
}
