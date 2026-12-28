using System.Collections.Concurrent;
using System.Text.Json.Nodes;
using CrucibleAI.Assertions;
using CrucibleAI.Config;
using CrucibleAI.Judging;
using CrucibleAI.Options;
using CrucibleAI.Providers;
using CrucibleAI.Reports;
using CrucibleAI.Tracing;

namespace CrucibleAI.Engine;

internal sealed class EngineSession
{
    private readonly ITraceOutput _output;
    private readonly RunSettings _settings;
    private readonly JudgeStampFactory _stamps = new();
    private readonly JudgeChannel _default;
    private readonly Func<JudgeTarget, IJudgeClient> _named;
    private readonly ConcurrentDictionary<string, Lazy<JudgeChannel>> _channels = new(StringComparer.Ordinal);

    public EngineSession(
        JudgeConfig config, IJudgeClient judge, TimeProvider time, ITraceOutput output, Func<JudgeTarget, IJudgeClient>? named = null)
        : this(
            config.Run,
            ChatEndpoint.For(config.Judge).Name,
            config.Model,
            config.Meta,
            new JudgeStampFactory().For(ChatEndpoint.For(config.Judge).Name, config.Model),
            judge,
            time,
            output,
            new ConcurrencyLimiter(config.RateLimit?.MaxConcurrency),
            named)
    {
    }

    public EngineSession(
        RunSettings settings,
        string provider,
        string model,
        JsonObject? meta,
        JudgeStamp stamp,
        IJudgeClient judge,
        TimeProvider time,
        ITraceOutput output,
        ConcurrencyLimiter? limiter = null,
        Func<JudgeTarget, IJudgeClient>? named = null)
    {
        var exchange = new JudgeExchange(judge, time);
        _output = output;
        _settings = settings;
        _named = named ?? (config => new ChatCompletionsClient(config));
        _default = new JudgeChannel(judge, limiter ?? ConcurrencyLimiter.Uncapped, Reporter(stamp));
        TestDefaults = settings.TestDefaults;
        Invocation = settings.Invocation;
        ConfigNames = [.. settings.Configs?.Keys ?? []];
        Coherent = new CoherentAssertion(exchange);
        Extract = new ExtractAssertion(exchange);
        Trace = new DebugTrace(
            new TraceSettings(settings.Verbosity, provider, model, meta, settings.TestDefaultsNode, settings.ExcerptChars),
            output);
    }

    public RunOptions TestDefaults { get; }

    public Invocation Invocation { get; }

    public IReadOnlyCollection<string> ConfigNames { get; }

    public CoherentAssertion Coherent { get; }

    public ExtractAssertion Extract { get; }

    public DebugTrace Trace { get; }

    public JudgeChannel Channel(string? config)
    {
        if (config is null || string.Equals(config, JudgeConfig.DefaultName, StringComparison.Ordinal))
        {
            return _default;
        }
        return _channels.GetOrAdd(config, name => new Lazy<JudgeChannel>(() => Named(name))).Value;
    }

    public void WritePassingReport(Func<string> report)
    {
        if (_settings.Verbosity == Verbosity.Default)
        {
            return;
        }
        WriteReport(report);
    }

    public void WriteReport(Func<string> report)
    {
        try
        {
            _output.Write(report() + "\n");
        }
        catch (Exception failure) when (failure is not OutOfMemoryException)
        {
        }
    }

    private JudgeChannel Named(string name)
    {
        if (_settings.Configs is null || !_settings.Configs.TryGetValue(name, out var config))
        {
            throw CrucibleException.Config($"Unknown config \"{name}\": the config file does not define it under \"configs\".");
        }
        return new JudgeChannel(
            _named(config),
            new ConcurrencyLimiter(config.RateLimit?.MaxConcurrency),
            Reporter(_stamps.For(ChatEndpoint.For(config).Name, config.Model)));
    }

    private ReportRenderer Reporter(JudgeStamp stamp) => new(new ReportSettings(_settings.ExcerptChars, _settings.Verbosity, stamp));
}
