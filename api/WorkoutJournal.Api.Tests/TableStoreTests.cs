using System.Net.Sockets;
using Azure.Data.Tables;
using WorkoutJournal.Api.Plan;
using WorkoutJournal.Api.Storage;

namespace WorkoutJournal.Api.Tests;

/// <summary>Runs against Azurite (table service on 127.0.0.1:10002); silently passes when it is not running.</summary>
public class TableStoreTests
{
    private static async Task<bool> AzuriteUpAsync()
    {
        try
        {
            using var client = new TcpClient();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
            // Await socket completion: blocking a test worker can starve the thread pool on small CI runners.
            await client.ConnectAsync("127.0.0.1", 10002, timeout.Token);
            return true;
        }
        catch (Exception e) when (e is SocketException or OperationCanceledException)
        {
            // CI must fail rather than silently bypassing the storage integration tests.
            if (Environment.GetEnvironmentVariable("REQUIRE_AZURITE") == "1")
                throw new InvalidOperationException(
                    "REQUIRE_AZURITE=1 but Azurite is not reachable on 127.0.0.1:10002 within 5 seconds.", e);
            return false;
        }
    }

    private static async Task<Workout> FinishedWithSnapshot(TableWorkoutStore store, string u, ExerciseTemplate[] snap, DateTimeOffset t0, CancellationToken ct)
    {
        var w = new Workout("snap", "day1", "Day 1", t0.AddYears(-1), t0.AddYears(-1).AddHours(1), WorkoutStatus.Finished, "user", 0, 0, snap);
        await store.CreateAsync(u, w, ct);
        return (await store.GetAsync(u, "snap", ct))!;
    }

    [Fact]
    public async Task Roundtrip_active_finished_and_sets()
    {
        if (!await AzuriteUpAsync()) return;
        var conn = "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;TableEndpoint=http://127.0.0.1:10002/devstoreaccount1;";
        var store = new TableWorkoutStore(new TableServiceClient(conn));
        await store.EnsureTablesAsync();
        var u = "user-" + Guid.NewGuid().ToString("N");
        var ct = CancellationToken.None;
        var t0 = DateTimeOffset.UtcNow;

        var w = new Workout("w1", "day1", "Day 1 – Chest", t0, null, WorkoutStatus.Active, null, 0, 0, [], IsDemo: true);
        await store.CreateAsync(u, w, ct);
        Assert.Equal("w1", (await store.GetActiveAsync(u, ct))!.Id);
        Assert.True((await store.GetActiveAsync(u, ct))!.IsDemo);
        Assert.Null(await store.GetLastFinishedAsync(u, ct));

        var snap = new[] { new ExerciseTemplate("flat-chest-press", "Flat Chest Press", 5, 4, 8, 120) };
        Assert.Equal("flat-chest-press", (await FinishedWithSnapshot(store, u, snap, t0, ct)).Exercises[0].Id);
        await store.UpsertSetAsync(u, "w1", new SetLog(0, 1, 6, 82.5, t0, "flat-chest-press"), ct);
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
        var w2 = new Workout("w2", "day2", "Day 2", t0.AddDays(1), t0.AddDays(1).AddHours(1), WorkoutStatus.Finished, "user", 0, 0, []);
        await store.CreateAsync(u, w2, ct);
        Assert.Equal("w2", (await store.GetLastFinishedAsync(u, ct))!.Id);
        Assert.Null(await store.GetAsync("someone-else", "w1", ct));

        // Deleting one workout removes its sets but leaves other workouts and users untouched.
        await store.UpsertSetAsync(u, "w2", new SetLog(0, 0, 5, 40, t0), ct);
        var other = u + "-other";
        await store.CreateAsync(other, w, ct);
        await store.UpsertSetAsync(other, "w1", new SetLog(0, 0, 5, 30, t0), ct);
        await store.DeleteAsync(u, w, ct);
        Assert.Null(await store.GetAsync(u, "w1", ct));
        Assert.Empty(await store.GetSetsAsync(u, "w1", ct));
        Assert.Single(await store.GetSetsAsync(u, "w2", ct));
        Assert.NotNull(await store.GetAsync(other, "w1", ct));
        Assert.Single(await store.GetSetsAsync(other, "w1", ct));
    }

    [Fact]
    public async Task History_queries_return_only_the_users_finished_workouts_and_sets()
    {
        if (!await AzuriteUpAsync()) return;
        var conn = "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;TableEndpoint=http://127.0.0.1:10002/devstoreaccount1;";
        var store = new TableWorkoutStore(new TableServiceClient(conn));
        await store.EnsureTablesAsync();
        var u = "user-" + Guid.NewGuid().ToString("N");
        var other = u + "x";      // shares the prefix; must not leak
        var ct = CancellationToken.None;
        var t0 = DateTimeOffset.UtcNow;

        await store.CreateAsync(u, new Workout("w1", "day1", "Day 1", t0, t0.AddHours(1), WorkoutStatus.Finished, "user", 0, 0, []), ct);
        await store.CreateAsync(u, new Workout("w2", "day2", "Day 2", t0.AddDays(1), null, WorkoutStatus.Active, null, 0, 0, []), ct);
        await store.CreateAsync(other, new Workout("w3", "day1", "Day 1", t0, t0.AddHours(1), WorkoutStatus.Finished, "user", 0, 0, []), ct);
        await store.UpsertSetAsync(u, "w1", new SetLog(0, 0, 5, 80, t0), ct);
        await store.UpsertSetAsync(u, "w1", new SetLog(0, 7, 3, 95, t0), ct);
        await store.UpsertSetAsync(other, "w3", new SetLog(0, 0, 5, 60, t0), ct);

        Assert.Equal(["w1"], (await store.ListFinishedAsync(u, ct)).Select(w => w.Id).ToArray());
        var sets = await store.GetAllSetsAsync(u, ct);
        Assert.Equal(2, sets.Count);
        Assert.All(sets, s => Assert.Equal("w1", s.WorkoutId));
    }

    [Fact]
    public async Task Plan_save_is_versioned_and_rejects_stale_revisions()
    {
        if (!await AzuriteUpAsync()) return;
        var conn = "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;TableEndpoint=http://127.0.0.1:10002/devstoreaccount1;";
        var store = new TableWorkoutStore(new TableServiceClient(conn));
        await store.EnsureTablesAsync();
        var u = "user-" + Guid.NewGuid().ToString("N");
        var ct = CancellationToken.None;
        var p0 = new ManagedPlan(0, [new ExerciseDef("a", "A", Tags: ["Chest"], IsDemo: true)], []);
        var p1 = p0 with { Revision = 1 };
        Assert.Null(await store.GetPlanAsync(u, ct));
        Assert.True(await store.SavePlanAsync(u, p1, p0, ct));
        Assert.False(await store.SavePlanAsync(u, p1 with { Revision = 1 }, p0, ct));
        Assert.True(await store.SavePlanAsync(u, p1 with { Revision = 2 }, p1, ct));
        Assert.Equal(2, (await store.GetPlanAsync(u, ct))!.Revision);
        Assert.Equal(["Chest"], (await store.GetPlanAsync(u, ct))!.Exercises.Single().Tags);
        Assert.True((await store.GetPlanAsync(u, ct))!.Exercises.Single().IsDemo);
        var table = new TableServiceClient(conn).GetTableClient("WorkoutPlans");
        var versions = new List<int>();
        await foreach (var row in table.QueryAsync<TableEntity>(r => r.PartitionKey == u && r.RowKey != "head", cancellationToken: ct))
            versions.Add(row.GetInt32("Revision")!.Value);
        Assert.Equal([0, 1, 2], versions.OrderBy(x => x).ToArray());
    }
}
