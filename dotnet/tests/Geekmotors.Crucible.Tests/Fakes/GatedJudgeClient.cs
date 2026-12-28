using System.Text.Json.Nodes;
using CrucibleAI.Providers;

namespace CrucibleAI.Tests.Fakes;

internal sealed class GatedJudgeClient(Task release) : IJudgeClient
{
    public async Task<string> CompleteAsync(JudgeRequest request, IJudgeObserver observer, CancellationToken cancellation)
    {
        await release.WaitAsync(cancellation);
        return new JsonObject { ["verdict"] = true, ["reasoning"] = request.Prompt }.ToJsonString();
    }
}
