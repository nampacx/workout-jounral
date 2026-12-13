using System.Net.Sockets;
using Azure.Data.Tables;
using WorkoutJournal.Api.Storage;

namespace WorkoutJournal.Api.Tests;

/// <summary>Runs against Azurite (table service on 127.0.0.1:10002); silently passes when it is not running.</summary>
public class TableStoreTests
{
    private static bool AzuriteUp()
    {
        try { using var c = new TcpClient(); return c.ConnectAsync("127.0.0.1", 10002).Wait(300); }
        catch { return false; }
    }

    [Fact]
    public async Task Roundtrip_active_finished_and_sets()
    {
        if (!AzuriteUp()) return;
        var conn = "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;TableEndpoint=http://127.0.0.1:10002/devstoreaccount1;";
        var store = new TableWorkoutStore(new TableServiceClient(conn));
        await store.EnsureTablesAsync();
        var u = "user-" + Guid.NewGuid().ToString("N");
        var ct = CancellationToken.None;
        var t0 = DateTimeOffset.UtcNow;

        var w = new Workout("w1", "day1", "Day 1 – Chest", t0, null, WorkoutStatus.Active, null, 0, 0);
        await store.CreateAsync(u, w, ct);
        Assert.Equal("w1", (await store.GetActiveAsync(u, ct))!.Id);
        Assert.Null(await store.GetLastFinishedAsync(u, ct));

        await store.UpsertSetAsync(u, "w1", new SetLog(0, 1, 6, 82.5, t0), ct);
        await store.UpsertSetAsync(u, "w1", new SetLog(0, 0, 5, 80, t0), ct);
        await store.UpsertSetAsync(u, "w1", new SetLog(0, 1, 7, 82.5, t0), ct);
        var sets = await store.GetSetsAsync(u, "w1", ct);
        Assert.Equal([(0, 0, 5), (0, 1, 7)], sets.Select(s => (s.Exercise, s.Set, s.Reps)).ToArray());

        await store.UpdateAsync(u, w with { Status = WorkoutStatus.Finished, EndedAtUtc = t0.AddHours(1), EndedBy = "user" }, ct);
        Assert.Null(await store.GetActiveAsync(u, ct));
        var last = (await store.GetLastFinishedAsync(u, ct))!;
        Assert.Equal("user", last.EndedBy);
        Assert.Equal(t0.AddHours(1), last.EndedAtUtc);

        // newer workout sorts first; other users are isolated
        var w2 = new Workout("w2", "day2", "Day 2", t0.AddDays(1), t0.AddDays(1).AddHours(1), WorkoutStatus.Finished, "user", 0, 0);
        await store.CreateAsync(u, w2, ct);
        Assert.Equal("w2", (await store.GetLastFinishedAsync(u, ct))!.Id);
        Assert.Null(await store.GetAsync("someone-else", "w1", ct));
    }
}
