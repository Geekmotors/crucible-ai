namespace CrucibleAI;

/// <summary>What Crucible leaves out of everything it prints for a test: its reports and the debug trace.</summary>
public enum Redaction
{
    /// <summary>Nothing is left out.</summary>
    None,

    /// <summary>
    /// The judged text, the facts, the judge prompt and the message of the exception a failed run threw are replaced;
    /// the failed test's exception then has no inner exception.
    /// </summary>
    Content,

    /// <summary>
    /// As <see cref="Content"/>, and what the judge wrote is replaced too: its reasoning, its raw replies and extracted
    /// values. Verdicts, counts and pass rates remain.
    /// </summary>
    All,
}
