namespace CrucibleAI.Tests.Constants;

internal static class NamedConfigs
{
    public const string Name = "csam";
    public const string Undefined = "no-such-config";
    public const string NamedModel = "named-judge-model";
    public const string DefaultJudge = "the default judge";
    public const string NamedJudge = "the named judge";
    public const string Config =
        """{ "provider": "openrouter", "model": "judge-model", "configs": { "csam": { "provider": "openai", "model": "named-judge-model" } } }""";
    public const string ConfigsForAChatClient =
        """{ "configs": { "csam": { "provider": "openai", "model": "named-judge-model" } } }""";
    public const string IncompleteConfigForAChatClient = """{ "configs": { "csam": { "model": "named-judge-model" } } }""";
    public const string TopLevelFillsANamedConfigForAChatClient =
        """{ "provider": "openai", "configs": { "csam": { "model": "named-judge-model" } } }""";
    public const int Cap = 2;
    public const int OverCap = 3;
    public const int OneAtATime = 1;
    public const string Value = "ran";
    public static readonly RunOptions NamedSmoke = new() { Runs = 1, Threshold = 1, Config = Name };
    public static readonly RunOptions UndefinedSmoke = new() { Runs = 1, Threshold = 1, Config = Undefined };
}
