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
    public Task<IReadOnlyList<SetLog>> GetSetsAsync(string u, string id, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<SetLog>>(Sets.Where(s => s.Key.Item1 == u && s.Key.Item2 == id).Select(s => s.Value).ToList());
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
    [InlineData(0, 5, 5, 80.0)]   // 5 sets => index 0..4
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
