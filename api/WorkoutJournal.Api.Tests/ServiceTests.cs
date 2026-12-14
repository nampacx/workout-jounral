using System.Text;
using Microsoft.Extensions.Time.Testing;
using WorkoutJournal.Api.Auth;
using WorkoutJournal.Api.Plan;
using WorkoutJournal.Api.Services;
using WorkoutJournal.Api.Storage;

namespace WorkoutJournal.Api.Tests;

public sealed class InMemoryStore : IWorkoutStore
{
    public readonly Dictionary<(string, string), Workout> Workouts = new();
    public readonly Dictionary<(string, string, int, int), SetLog> Sets = new();

    public Task<Workout?> GetActiveAsync(string u, CancellationToken ct) =>
        Task.FromResult(Workouts.Where(w => w.Key.Item1 == u && w.Value.Status == "active").Select(w => w.Value).FirstOrDefault());
    public Task<Workout?> GetAsync(string u, string id, CancellationToken ct) =>
        Task.FromResult(Workouts.GetValueOrDefault((u, id)));
    public Task<Workout?> GetLastFinishedAsync(string u, CancellationToken ct) =>
        Task.FromResult(Workouts.Where(w => w.Key.Item1 == u && w.Value.Status == "finished")
            .OrderByDescending(w => w.Value.StartedAtUtc).Select(w => w.Value).FirstOrDefault());
    public Task CreateAsync(string u, Workout w, CancellationToken ct) { Workouts[(u, w.Id)] = w; return Task.CompletedTask; }
    public Task UpdateAsync(string u, Workout w, CancellationToken ct) { Workouts[(u, w.Id)] = w; return Task.CompletedTask; }
    public Task DeleteAsync(string u, Workout w, CancellationToken ct)
    {
        Workouts.Remove((u, w.Id));
        foreach (var key in Sets.Keys.Where(k => k.Item1 == u && k.Item2 == w.Id).ToList()) Sets.Remove(key);
        return Task.CompletedTask;
    }
    public Task<IReadOnlyList<SetLog>> GetSetsAsync(string u, string id, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<SetLog>>(Sets.Where(s => s.Key.Item1 == u && s.Key.Item2 == id).Select(s => s.Value).ToList());
    public Task<IReadOnlyList<Workout>> ListFinishedAsync(string u, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<Workout>>(Workouts.Where(w => w.Key.Item1 == u && w.Value.Status == "finished")
            .Select(w => w.Value).OrderBy(w => w.StartedAtUtc).ToList());
    public Task<IReadOnlyList<WorkoutSet>> GetAllSetsAsync(string u, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<WorkoutSet>>(Sets.Where(s => s.Key.Item1 == u)
            .Select(s => new WorkoutSet(s.Key.Item2, s.Value)).ToList());
    public Task UpsertSetAsync(string u, string id, SetLog s, CancellationToken ct) { Sets[(u, id, s.Exercise, s.Set)] = s; return Task.CompletedTask; }
}

public class ServiceTests
{
    private readonly InMemoryStore _store = new();
    private readonly FakeTimeProvider _clock = new(new DateTimeOffset(2026, 12, 1, 18, 0, 0, TimeSpan.Zero));
    private readonly WorkoutService _svc;
    private readonly CancellationToken _ct = CancellationToken.None;

    public ServiceTests() => _svc = new WorkoutService(_store, PlanCatalog.LoadEmbedded(), _clock);

    [Fact]
    public async Task Suggests_day1_when_no_history()
    {
        var t = await _svc.GetTemplatesAsync("u1", _ct);
        Assert.Equal("day1", t.SuggestedTemplateId);
        Assert.Equal(5, t.Days.Count);
    }

    [Theory]
    [InlineData("day1", "day2")]
    [InlineData("day4", "day5")]
    [InlineData("day5", "day1")]
    public async Task Suggests_next_day_after_last_finished(string last, string expected)
    {
        var w = (await _svc.StartAsync("u1", last, _ct)).Workout;
        await _svc.FinishAsync("u1", w.Id, _ct);
        Assert.Equal(expected, (await _svc.GetTemplatesAsync("u1", _ct)).SuggestedTemplateId);
    }

    [Fact]
    public async Task Start_records_start_time_and_rejects_second_active()
    {
        var v = await _svc.StartAsync("u1", "day1", _ct);
        Assert.Equal(_clock.GetUtcNow(), v.Workout.StartedAtUtc);
        Assert.Null(v.Workout.EndedAtUtc);
        var ex = await Assert.ThrowsAsync<DomainException>(() => _svc.StartAsync("u1", "day2", _ct));
        Assert.Equal(409, ex.Status);
    }

    [Fact]
    public async Task Start_rejects_unknown_template()
    {
        var ex = await Assert.ThrowsAsync<DomainException>(() => _svc.StartAsync("u1", "nope", _ct));
        Assert.Equal(400, ex.Status);
    }

    [Fact]
    public async Task Finish_sets_end_to_now()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        _clock.Advance(TimeSpan.FromMinutes(70));
        var done = (await _svc.FinishAsync("u1", w.Id, _ct)).Workout;
        Assert.Equal("finished", done.Status);
        Assert.Equal("user", done.EndedBy);
        Assert.Equal(_clock.GetUtcNow(), done.EndedAtUtc);
        Assert.Null(await _svc.GetActiveAsync("u1", _ct));
    }

    [Fact]
    public async Task Close_uses_last_logged_set_time()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        _clock.Advance(TimeSpan.FromMinutes(10));
        await _svc.LogSetAsync("u1", w.Id, 0, 0, 5, 80, _ct);
        var logged = _clock.GetUtcNow();
        _clock.Advance(TimeSpan.FromDays(2));
        var done = (await _svc.CloseAsync("u1", w.Id, _ct)).Workout;
        Assert.Equal(logged, done.EndedAtUtc);
        Assert.Equal("auto", done.EndedBy);
    }

    [Fact]
    public async Task Close_without_sets_ends_at_start()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        _clock.Advance(TimeSpan.FromHours(5));
        Assert.Equal(w.StartedAtUtc, (await _svc.CloseAsync("u1", w.Id, _ct)).Workout.EndedAtUtc);
    }

    [Theory]
    [InlineData(-1, 0, 5, 80.0)]
    [InlineData(4, 0, 5, 80.0)]   // day1 has 4 exercises
    [InlineData(0, 12, 5, 80.0)]  // at most 12 sets per exercise => index 0..11
    [InlineData(0, 0, 101, 80.0)]
    [InlineData(0, 0, 5, -1.0)]
    [InlineData(0, 0, 5, 80.1)]   // not a 0.25 step
    [InlineData(0, 0, 5, 1001.0)]
    public async Task LogSet_validates_input(int ex, int set, int reps, double kg)
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        var e = await Assert.ThrowsAsync<DomainException>(() => _svc.LogSetAsync("u1", w.Id, ex, set, reps, kg, _ct));
        Assert.Equal(400, e.Status);
    }

    [Fact]
    public async Task LogSet_accepts_extra_sets_beyond_the_plan()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;   // plan: 5 sets for exercise 0
        var log = await _svc.LogSetAsync("u1", w.Id, 0, 7, 3, 95, _ct);
        Assert.Equal(7, log.Set);
        await _svc.LogSetAsync("u1", w.Id, 0, 11, 1, 100, _ct);
        var p = await _svc.SetPositionAsync("u1", w.Id, 0, 7, _ct);
        Assert.Equal(7, p.CurrentSet);
    }

    [Fact]
    public async Task History_returns_only_finished_workouts_of_the_user_with_exercise_names()
    {
        var a = (await _svc.StartAsync("u1", "day2", _ct)).Workout;          // day2 exercise 0 = Deadlift
        await _svc.LogSetAsync("u1", a.Id, 0, 0, 3, 140, _ct);
        await _svc.LogSetAsync("u1", a.Id, 0, 7, 1, 180, _ct);
        _clock.Advance(TimeSpan.FromHours(1));
        await _svc.FinishAsync("u1", a.Id, _ct);

        _clock.Advance(TimeSpan.FromDays(1));
        var active = (await _svc.StartAsync("u1", "day1", _ct)).Workout;     // still active => excluded
        await _svc.LogSetAsync("u1", active.Id, 0, 0, 5, 80, _ct);

        var other = (await _svc.StartAsync("u2", "day1", _ct)).Workout;
        await _svc.LogSetAsync("u2", other.Id, 0, 0, 5, 60, _ct);
        await _svc.FinishAsync("u2", other.Id, _ct);

        var h = await _svc.GetHistoryAsync("u1", _ct);
        var only = Assert.Single(h.Workouts);
        Assert.Equal(a.Id, only.Workout.Id);
        Assert.Equal([("deadlift", "Deadlift", 0, 140.0), ("deadlift", "Deadlift", 7, 180.0)],
            only.Sets.Select(s => (s.ExerciseId, s.Name, s.Set, s.WeightKg)).ToArray());
    }

    [Fact]
    public void Catalog_gives_a_shared_exercise_one_id_across_days()
    {
        var c = PlanCatalog.LoadEmbedded();
        var d1 = c.Find("day1")!.Exercises.Single(e => e.Name == "Lateral Raises");
        var d3 = c.Find("day3")!.Exercises.Single(e => e.Name == "Lateral Raises");
        Assert.Equal("lateral-raises", d1.Id);
        Assert.Equal(d1.Id, d3.Id);
        Assert.Equal(c.Plan.Exercises.Count, c.Plan.Exercises.Select(e => e.Id).Distinct().Count());
    }

    [Fact]
    public void Catalog_rejects_unknown_and_duplicate_exercise_ids()
    {
        var day = (string ex) => new DayDef("d", "D", "Day", [new DayExerciseDef(ex, 3, 5, 8, 60)]);
        Assert.Throws<InvalidOperationException>(() => PlanCatalog.FromFile(new PlanFile("v", [new ExerciseDef("a", "A")], [day("missing")])));
        Assert.Throws<InvalidOperationException>(() => PlanCatalog.FromFile(new PlanFile("v", [new ExerciseDef("a", "A"), new ExerciseDef("a", "B")], [day("a")])));
    }

    [Fact]
    public async Task History_survives_later_plan_changes_because_workouts_snapshot_their_exercises()
    {
        var w = (await _svc.StartAsync("u1", "day2", _ct)).Workout;
        var log = await _svc.LogSetAsync("u1", w.Id, 0, 0, 3, 140, _ct);
        Assert.Equal("deadlift", log.ExerciseId);
        await _svc.FinishAsync("u1", w.Id, _ct);

        // A later plan renames the exercise and reorders the day.
        var renamed = new PlanCatalog(new TrainingPlan("v99", [new ExerciseDef("deadlift", "Conventional Deadlift")],
            [new DayTemplate("day2", "Deadlift", "Day 2", [new ExerciseTemplate("deadlift", "Conventional Deadlift", 5, 2, 4, 120)])]));
        var h = await new WorkoutService(_store, renamed, _clock).GetHistoryAsync("u1", _ct);
        var set = Assert.Single(Assert.Single(h.Workouts).Sets);
        Assert.Equal(("deadlift", "Deadlift"), (set.ExerciseId, set.Name));
    }

    [Fact]
    public async Task LogSet_is_idempotent_upsert()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        await _svc.LogSetAsync("u1", w.Id, 0, 0, 5, 80, _ct);
        await _svc.LogSetAsync("u1", w.Id, 0, 0, 6, 82.5, _ct);
        var sets = (await _svc.GetActiveAsync("u1", _ct))!.Sets;
        var s = Assert.Single(sets);
        Assert.Equal((6, 82.5), (s.Reps, s.WeightKg));
    }

    [Fact]
    public async Task Other_users_cannot_touch_workout()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        var e = await Assert.ThrowsAsync<DomainException>(() => _svc.FinishAsync("u2", w.Id, _ct));
        Assert.Equal(404, e.Status);
        Assert.Null(await _svc.GetActiveAsync("u2", _ct));
    }

    [Fact]
    public async Task Finished_workout_cannot_be_modified()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        await _svc.FinishAsync("u1", w.Id, _ct);
        var e = await Assert.ThrowsAsync<DomainException>(() => _svc.LogSetAsync("u1", w.Id, 0, 0, 5, 80, _ct));
        Assert.Equal(409, e.Status);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Delete_removes_owned_workout_and_sets(bool finished)
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        await _svc.LogSetAsync("u1", w.Id, 0, 0, 5, 80, _ct);
        if (finished) await _svc.FinishAsync("u1", w.Id, _ct);
        var other = (await _svc.StartAsync("u2", "day2", _ct)).Workout;
        await _svc.LogSetAsync("u2", other.Id, 0, 0, 5, 60, _ct);
        Assert.Equal(404, (await Assert.ThrowsAsync<DomainException>(() => _svc.DeleteAsync("u2", w.Id, _ct))).Status);
        await _svc.DeleteAsync("u1", w.Id, _ct);
        Assert.Null(await _store.GetAsync("u1", w.Id, _ct));
        Assert.Empty(await _store.GetSetsAsync("u1", w.Id, _ct));
        Assert.Empty((await _svc.GetHistoryAsync("u1", _ct)).Workouts);
        Assert.Null(await _svc.GetActiveAsync("u1", _ct));
        Assert.Equal("day1", (await _svc.GetTemplatesAsync("u1", _ct)).SuggestedTemplateId);
        Assert.NotNull(await _store.GetAsync("u2", other.Id, _ct));
        Assert.Single(await _store.GetSetsAsync("u2", other.Id, _ct));
        Assert.Equal(404, (await Assert.ThrowsAsync<DomainException>(() => _svc.DeleteAsync("u1", w.Id, _ct))).Status);
    }

    [Fact]
    public async Task Position_is_persisted()
    {
        var w = (await _svc.StartAsync("u1", "day1", _ct)).Workout;
        await _svc.SetPositionAsync("u1", w.Id, 2, 3, _ct);
        var a = (await _svc.GetActiveAsync("u1", _ct))!.Workout;
        Assert.Equal((2, 3), (a.CurrentExercise, a.CurrentSet));
    }
}

public class PrincipalTests
{
    private static string Header(string json) => Convert.ToBase64String(Encoding.UTF8.GetBytes(json));

    [Fact]
    public void Parses_valid_header()
    {
        var p = ClientPrincipal.Parse(Header("""{"identityProvider":"aad","userId":"abc","userDetails":"me@x","userRoles":["anonymous","authenticated","athlete"]}"""));
        Assert.NotNull(p);
        Assert.Equal("abc", p!.UserId);
        Assert.True(p.IsInRole("athlete"));
        Assert.False(p.IsInRole("admin"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not-base64!!")]
    public void Rejects_bad_headers(string? h) => Assert.Null(ClientPrincipal.Parse(h));

    [Fact]
    public void Rejects_missing_user_id() =>
        Assert.Null(ClientPrincipal.Parse(Header("""{"userRoles":["athlete"]}""")));
}
