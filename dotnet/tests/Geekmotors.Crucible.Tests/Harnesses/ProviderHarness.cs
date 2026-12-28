using CrucibleAI.Config;
using CrucibleAI.Providers;
using CrucibleAI.Tests.Constants;
using CrucibleAI.Tests.Fakes;

namespace CrucibleAI.Tests.Harnesses;

internal sealed class ProviderHarness
{
    private static readonly Dictionary<string, string> DefaultKey = new(StringComparer.Ordinal)
    {
        [JudgeSettings.KeyVariable] = JudgeSettings.Key,
    };

    public ProviderHarness(string configText, IReadOnlyDictionary<string, string>? variables = null, IRetryBackoff? backoff = null)
    {
        Backoff = backoff ?? new ImmediateBackoff();
        Environment = new FakeEnvironment(variables ?? DefaultKey);
        Config = Load(configText, Environment);
    }

    public FakeEnvironment Environment { get; }

    public JudgeConfig Config { get; }

    public RecordingWarningSink Warnings { get; } = new();

    public IRetryBackoff Backoff { get; }

    public ChatCompletionsClient Client(params Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>>[] answers) =>
        new(Config.Judge, new HttpClient(new ScriptedHandler(answers)), Environment, Backoff, Warnings);

    public static JudgeConfig Load(string configText, IEnvironment environment)
    {
        var files = new FakeConfigFileSystem().WithFile(Path.Combine(ConfigFixtureHarness.ProjectDirectory, ConfigPaths.JsonName), configText);
        return new ConfigLoader(new ConfigFileLocator(files, () => ConfigFixtureHarness.ProjectDirectory), environment).Load();
    }

    public static JudgeRequest Request => new(JudgeSettings.System, JudgeSettings.Prompt);
}
