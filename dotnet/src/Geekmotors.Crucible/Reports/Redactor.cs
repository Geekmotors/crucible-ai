using System.Globalization;
using CrucibleAI.Runs;
using CrucibleAI.Verdicts;

namespace CrucibleAI.Reports;

internal sealed class Redactor
{
    public const string Hidden = "[redacted]";

    private const string HiddenMessage = "[message redacted]";

    public TestRecord Test(TestRecord test) =>
        test.Redact == Redaction.None ? test : test with { Results = test.Results.Select(result => Result(result, test.Redact)).ToArray() };

    public RunCause? Cause(RunStatus status, RunCause? cause, Redaction level) =>
        level != Redaction.None && status == RunStatus.Failed && cause is not null ? cause with { Message = HiddenMessage } : cause;

    public JudgeCall Call(JudgeCall call, Redaction level)
    {
        if (level == Redaction.None)
        {
            return call;
        }
        var all = level == Redaction.All;
        return call switch
        {
            VerdictCall verdict => verdict with
            {
                Response = Sized(verdict.Response),
                Facts = Facts(verdict.Facts),
                Reasoning = all ? Sized(verdict.Reasoning) : verdict.Reasoning,
            },
            ExtractionCall extraction => extraction with
            {
                Response = Sized(extraction.Response),
                Facts = Facts(extraction.Facts),
                Reasoning = all ? Sized(extraction.Reasoning) : extraction.Reasoning,
                Value = all ? Hidden : extraction.Value,
            },
            _ => call,
        };
    }

    private RunResult Result(RunResult result, Redaction level) => result with
    {
        Cause = Cause(result.Status, result.Cause, level),
        Calls = result.Calls.Select(call => Call(call, level)).ToArray(),
    };

    private static string Sized(string text) => string.Create(CultureInfo.InvariantCulture, $"[redacted, {text.Length} chars]");

    private static IReadOnlyList<string> Facts(IReadOnlyList<string> facts) =>
        facts.Count == 0 ? facts : [string.Create(CultureInfo.InvariantCulture, $"[redacted, {facts.Count} fact(s)]")];
}
