using CrucibleAI.Providers;
using CrucibleAI.Reports;

namespace CrucibleAI.Judging;

internal sealed record JudgeChannel(IJudgeClient Client, ConcurrencyLimiter Limiter, ReportRenderer Reports);
