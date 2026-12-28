using System.Runtime.CompilerServices;
using CrucibleAI.Xunit;
using Xunit;
using Xunit.v3;

namespace CrucibleAI;

/// <summary>
/// Marks a data-driven test method that Crucible runs <see cref="Runs"/> times per data row, each row reported as one xUnit
/// result with its own runs and facts. Use it in place of <c>[Theory]</c>, with xUnit's data attributes
/// (<c>[InlineData]</c>, <c>[MemberData]</c>, <c>[ClassData]</c>). Settings resolve as for <see cref="CrucibleFactAttribute"/>.
/// </summary>
/// <param name="sourceFilePath">Filled in by the compiler.</param>
/// <param name="sourceLineNumber">Filled in by the compiler.</param>
[XunitTestCaseDiscoverer(typeof(CrucibleTheoryDiscoverer))]
[AttributeUsage(AttributeTargets.Method, AllowMultiple = false)]
public sealed class CrucibleTheoryAttribute(
    [CallerFilePath] string? sourceFilePath = null,
    [CallerLineNumber] int sourceLineNumber = -1) : TheoryAttribute(sourceFilePath, sourceLineNumber), ICrucibleSettings
{
    private readonly CrucibleSettings _settings = new();

    /// <summary>How many times the test runs, each run on its own test-class instance. At least 1. Reads 0 when not set here (inherited).</summary>
    public int Runs { get => _settings.Runs ?? 0; set => _settings.Runs = value; }

    /// <summary>The share of runs that must pass, greater than 0 and at most 1. Reads 0 when not set here (inherited).</summary>
    public double Threshold { get => _settings.Threshold ?? 0; set => _settings.Threshold = value; }

    /// <summary>Milliseconds each judge reply may take. Reads 0 when not set here (inherited).</summary>
    public int InferenceTimeout { get => _settings.InferenceTimeout ?? 0; set => _settings.InferenceTimeout = value; }

    /// <summary>
    /// Milliseconds the whole test (every run) may take; Crucible's deadline, separate from xUnit's <c>Timeout</c>.
    /// Reads 0 when not set here (inherited).
    /// </summary>
    public int TestTimeout { get => _settings.TestTimeout ?? 0; set => _settings.TestTimeout = value; }

    /// <summary>Whether extract calls use the strict mode unless the call says otherwise. Reads false when not set here (inherited).</summary>
    public bool Strict { get => _settings.Strict ?? false; set => _settings.Strict = value; }

    /// <summary>
    /// Whether the test is measured instead of gated: it never fails on its pass rate and writes its pass rate, likely range
    /// and a suggested gate to standard output. <c>CRUCIBLE_MODE=measure</c> measures every test. Reads false when not set
    /// here (inherited).
    /// </summary>
    public bool Measure { get => _settings.Measure ?? false; set => _settings.Measure = value; }

    /// <summary>
    /// What Crucible leaves out of the test's reports and debug trace: <see cref="Redaction.Content"/> replaces the judged
    /// text, the facts, the judge prompt and the message of the exception a failed run threw; <see cref="Redaction.All"/>
    /// also replaces the judge's reasoning, raw replies and extracted values. Reads <see cref="Redaction.None"/> when not
    /// set here (inherited).
    /// </summary>
    public Redaction Redact { get => _settings.Redact ?? Redaction.None; set => _settings.Redact = value; }

    /// <summary>
    /// The name of the judge config the test is judged with: <c>"default"</c> (the config file's top-level provider and
    /// model) or a name defined under <c>configs</c> in the config file. A name the config file does not define fails the
    /// test with a config error. Reads null when not set here (inherited).
    /// </summary>
    public string? Config { get => _settings.Config; set => _settings.Config = value; }

    /// <summary>Whether the runs execute one after another instead of all at once. Reads false when not set here (inherited).</summary>
    public bool Sequential { get => _settings.Sequential ?? false; set => _settings.Sequential = value; }

    CrucibleSettings ICrucibleSettings.Settings => _settings;
}
