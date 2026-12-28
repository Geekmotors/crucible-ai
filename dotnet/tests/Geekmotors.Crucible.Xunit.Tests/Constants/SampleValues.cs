namespace CrucibleAI.Xunit.Tests.Constants;

internal static class SampleValues
{
    public const int AssemblyInferenceTimeout = 4321;
    public const int ClassRuns = 5;
    public const double ClassThreshold = 0.6;
    public const int MethodRuns = 2;
    public const int OuterRuns = 7;
    public const int InnerRuns = 4;
    public const int BaseRuns = 8;
    public const int BaseTestTimeout = 9000;
    public const int DerivedRuns = 6;
    public const int InvalidRuns = 0;
    public const int BuiltInRuns = 10;
    public const double BuiltInThreshold = 0.9;
    public const string ClassConfig = "class-config";
    public const string MethodConfig = "method-config";
    public const string BlankConfig = " ";
    public static readonly string[] DefinedConfigs = [ClassConfig, MethodConfig];
}
