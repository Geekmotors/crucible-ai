namespace CrucibleAI.Judging;

internal sealed class ConcurrencyLimiter(int? cap)
{
    private readonly object _gate = new();
    private readonly LinkedList<TaskCompletionSource> _waiting = new();
    private int _active;

    public static ConcurrencyLimiter Uncapped { get; } = new(null);

    public async Task<T> RunAsync<T>(Func<Task<T>> task, CancellationToken cancellation)
    {
        await EnterAsync(cancellation).ConfigureAwait(false);
        try
        {
            return await task().ConfigureAwait(false);
        }
        finally
        {
            Leave();
        }
    }

    private async Task EnterAsync(CancellationToken cancellation)
    {
        cancellation.ThrowIfCancellationRequested();
        if (cap is not { } limit)
        {
            return;
        }
        LinkedListNode<TaskCompletionSource> place;
        lock (_gate)
        {
            if (_active < limit)
            {
                _active++;
                return;
            }
            place = _waiting.AddLast(new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously));
        }
        using (cancellation.Register(() => Abandon(place, cancellation)))
        {
            await place.Value.Task.ConfigureAwait(false);
        }
    }

    private void Abandon(LinkedListNode<TaskCompletionSource> place, CancellationToken cancellation)
    {
        lock (_gate)
        {
            if (place.List is null)
            {
                return;
            }
            _waiting.Remove(place);
        }
        place.Value.TrySetCanceled(cancellation);
    }

    private void Leave()
    {
        if (cap is null)
        {
            return;
        }
        TaskCompletionSource? next;
        lock (_gate)
        {
            next = _waiting.First?.Value;
            if (next is null)
            {
                _active--;
                return;
            }
            _waiting.RemoveFirst();
        }
        next.TrySetResult();
    }
}
