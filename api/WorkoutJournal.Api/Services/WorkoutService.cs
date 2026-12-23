using WorkoutJournal.Api.Plan;
using WorkoutJournal.Api.Storage;

namespace WorkoutJournal.Api.Services;

public sealed class DomainException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

public sealed record TemplatesResponse(
    string Version,
    int Revision,
    string SuggestedTemplateId,
    IReadOnlyList<DayTemplate> Days,
    IReadOnlyList<ExerciseDef> Exercises,
    bool HasDemoData);
public sealed record WorkoutView(Workout Workout, IReadOnlyList<SetLog> Sets);
public sealed record HistorySet(int Exercise, string ExerciseId, string Name, int Set, int Reps, double WeightKg, DateTimeOffset LoggedAtUtc);
public sealed record HistoryWorkout(Workout Workout, IReadOnlyList<HistorySet> Sets);
public sealed record HistoryResponse(IReadOnlyList<HistoryWorkout> Workouts);
public sealed record ManagePlanResponse(int Revision, IReadOnlyList<ExerciseDef> Exercises, IReadOnlyList<DayTemplate> Days);
public sealed record ManagePlanRequest(int Revision, IReadOnlyList<ExerciseDef> Exercises, IReadOnlyList<DayTemplate> Days);
public sealed record OfflineStartRequest(
    string? WorkoutId,
    DateTimeOffset? StartedAtUtc,
    int? PlanRevision,
    IReadOnlyList<ExerciseTemplate>? Exercises);
public sealed record DemoResult(bool HasDemoData, int WorkoutsCreated, int WorkoutsRemoved);

public sealed class WorkoutService(IWorkoutStore store, PlanCatalog catalog, TimeProvider clock)
{
    public const int MaxReps = 100;
    public const double MaxWeightKg = 1000;
    /// <summary>Upper bound of sets per exercise; the plan's set count is only the default (ramps / 1RM tests need more).</summary>
    public const int MaxSetsPerExercise = 12;

    public async Task<TemplatesResponse> GetTemplatesAsync(string userId, CancellationToken ct)
    {
        var last = await store.GetLastFinishedAsync(userId, ct);
        var plan = await CurrentPlanAsync(userId, ct);
        var days = VisibleDays(plan);
        var hasDemoData = plan.Exercises.Any(e => e.IsDemo && !e.Deleted) ||
            plan.Days.Any(d => d.IsDemo && !d.Deleted) ||
            (await store.ListFinishedAsync(userId, ct)).Any(w => w.IsDemo);
        return new TemplatesResponse(
            catalog.Plan.Version,
            plan.Revision,
            days.Count == 0 ? "" : Next(days, last?.TemplateId),
            days,
            plan.Exercises.Where(e => !e.Deleted).ToList(),
            hasDemoData);
    }

    private async Task<ManagedPlan> CurrentPlanAsync(string userId, CancellationToken ct) =>
        await store.GetPlanAsync(userId, ct) ?? DefaultPlan();

    private ManagedPlan DefaultPlan() => new(0, catalog.Plan.Exercises,
        catalog.Plan.Days.Select(d => d with { Version = 1 }).ToList());

    private static List<DayTemplate> VisibleDays(ManagedPlan plan) => plan.Days.Where(d => !d.Deleted)
        .Select(d => d with { Exercises = d.Exercises.Where(e => plan.Exercises.Any(x => x.Id == e.Id && !x.Deleted)).ToList() })
        .ToList();

    private static string Next(IReadOnlyList<DayTemplate> days, string? lastId)
    {
        var i = -1;
        for (var n = 0; n < days.Count; n++) if (days[n].Id == lastId) { i = n; break; }
        return days[(i + 1) % days.Count].Id;
    }

    public async Task<ManagePlanResponse> GetManagePlanAsync(string userId, CancellationToken ct)
    {
        var p = await CurrentPlanAsync(userId, ct);
        return new ManagePlanResponse(p.Revision, p.Exercises, p.Days);
    }

    public Task<ManagePlanResponse> SaveManagePlanAsync(string userId, ManagePlanRequest request, CancellationToken ct) =>
        SaveManagePlanAsync(userId, request, allowDemoMarkers: false, ct);

    private async Task<ManagePlanResponse> SaveManagePlanAsync(
        string userId, ManagePlanRequest request, bool allowDemoMarkers, CancellationToken ct)
    {
        var old = await CurrentPlanAsync(userId, ct);
        if (request.Revision != old.Revision) throw new DomainException(409, "This plan changed elsewhere. Reload and try again.");
        if (request.Exercises is null || request.Days is null) throw new DomainException(400, "Exercises and workouts are required.");
        if (request.Exercises.Count > 300 || request.Days.Count > 100) throw new DomainException(400, "Plan exceeds size limits.");
        if (request.Exercises.Any(e => e is null || string.IsNullOrWhiteSpace(e.Id) || e.Id.Length > 100 || string.IsNullOrWhiteSpace(e.Name) || e.Name.Length > 200 ||
                e.Tags is { Count: > 12 } || e.Tags?.Any(t => string.IsNullOrWhiteSpace(t) || t.Length > 40) == true) ||
            request.Exercises.Select(e => e.Id).Distinct(StringComparer.Ordinal).Count() != request.Exercises.Count ||
            request.Days.Any(d => d is null || string.IsNullOrWhiteSpace(d.Id) || d.Id.Length > 100 || d.Title?.Length > 200 || d.Name?.Length > 200 || string.IsNullOrWhiteSpace(d.Title) || string.IsNullOrWhiteSpace(d.Name) || d.Exercises is null || d.Exercises.Count > 100) ||
            request.Days.Select(d => d.Id).Distinct(StringComparer.Ordinal).Count() != request.Days.Count ||
            request.Days.SelectMany(d => d.Exercises).Any(e => e is null || (!request.Exercises.Any(x => x.Id == e.Id) && !old.Exercises.Any(x => x.Id == e.Id)) || string.IsNullOrWhiteSpace(e.Name) || e.Sets is < 1 or > 12 || e.RepsMin < 0 || e.RepsMax < e.RepsMin || e.RepsMax > MaxReps || e.RestSeconds is < 0 or > 3600))
            throw new DomainException(400, "Invalid plan data.");

        // A deleted exercise stays in the catalog permanently; its old sets remain resolvable.
        var oldExercises = old.Exercises.ToDictionary(e => e.Id);
        var submitted = request.Exercises.ToDictionary(
            e => e.Id,
            e => e with
            {
                Tags = NormalizeTags(e.Tags),
                IsDemo = allowDemoMarkers
                    ? e.IsDemo
                    : oldExercises.GetValueOrDefault(e.Id)?.IsDemo ?? false
            });
        foreach (var removed in old.Exercises.Where(e => !submitted.ContainsKey(e.Id))) submitted[removed.Id] = removed with { Deleted = true };
        var oldDays = old.Days.ToDictionary(d => d.Id);
        var requestedDays = request.Days.Concat(old.Days.Where(d => !request.Days.Any(x => x.Id == d.Id)).Select(d => d with { Deleted = true }));
        var days = requestedDays.Select(d =>
        {
            var previous = oldDays.GetValueOrDefault(d.Id);
            // Names always come from the exercise catalog, not client-provided snapshots.
            var exercises = d.Exercises.Where(e => !submitted[e.Id].Deleted)
                .Select(e => e with { Name = submitted[e.Id].Name }).ToList();
            var changed = previous is null || previous.Name != d.Name || previous.Title != d.Title || previous.Deleted != d.Deleted ||
                !previous.Exercises.SequenceEqual(exercises);
            return d with
            {
                Exercises = exercises,
                Version = changed ? (previous?.Version ?? 0) + 1 : previous!.Version,
                IsDemo = allowDemoMarkers ? d.IsDemo : previous?.IsDemo ?? false
            };
        }).ToList();
        var plan = new ManagedPlan(old.Revision + 1, submitted.Values.OrderBy(e => e.Id).ToList(), days);
        if (System.Text.Json.JsonSerializer.Serialize(plan).Length > 30000) throw new DomainException(400, "Plan is too large.");
        if (!await store.SavePlanAsync(userId, plan, old, ct)) throw new DomainException(409, "This plan changed elsewhere. Reload and try again.");
        return new ManagePlanResponse(plan.Revision, plan.Exercises, plan.Days);
    }

    private static IReadOnlyList<string> NormalizeTags(IReadOnlyList<string>? tags)
    {
        if (tags is null) return [];
        var normalized = new List<string>();
        foreach (var tag in tags)
        {
            var trimmed = tag.Trim();
            if (!normalized.Contains(trimmed, StringComparer.OrdinalIgnoreCase)) normalized.Add(trimmed);
        }
        return normalized;
    }

    public async Task<DemoResult> SeedDemoAsync(string userId, CancellationToken ct)
    {
        var old = await CurrentPlanAsync(userId, ct);
        var exercises = old.Exercises.ToList();
        foreach (var demo in DemoExercises())
        {
            var existingIndex = exercises.FindIndex(e => e.Id == demo.Id);
            if (existingIndex < 0) exercises.Add(demo);
            else exercises[existingIndex] = demo;
        }

        var days = old.Days.ToList();
        var exerciseById = exercises.ToDictionary(e => e.Id);
        foreach (var demo in DemoDays(exerciseById))
        {
            var existingIndex = days.FindIndex(d => d.Id == demo.Id);
            if (existingIndex < 0) days.Add(demo);
            else days[existingIndex] = demo with { Version = days[existingIndex].Version };
        }

        var planChanged = !System.Text.Json.JsonSerializer.Serialize(old.Exercises).Equals(
                              System.Text.Json.JsonSerializer.Serialize(exercises), StringComparison.Ordinal) ||
                          !System.Text.Json.JsonSerializer.Serialize(old.Days).Equals(
                              System.Text.Json.JsonSerializer.Serialize(days), StringComparison.Ordinal);
        if (planChanged)
            await SaveManagePlanAsync(userId, new ManagePlanRequest(old.Revision, exercises, days), allowDemoMarkers: true, ct);

        var existingIds = (await store.ListFinishedAsync(userId, ct)).Select(w => w.Id).ToHashSet(StringComparer.Ordinal);
        if (await store.GetActiveAsync(userId, ct) is { } active) existingIds.Add(active.Id);
        var demoDays = (await CurrentPlanAsync(userId, ct)).Days.Where(d => d.IsDemo && !d.Deleted).ToList();
        var created = 0;
        var now = clock.GetUtcNow();
        foreach (var (day, dayIndex) in demoDays.Select((day, index) => (day, index)))
        {
            for (var session = 0; session < 3; session++)
            {
                var id = $"demo-{dayIndex + 1}-{session + 1}";
                if (existingIds.Contains(id)) continue;
                var started = now.Date.AddDays(-16 + dayIndex * 2 + session * 4).AddHours(18);
                var ended = started.AddMinutes(48 + day.Exercises.Count * 4);
                var workout = new Workout(id, day.Id, day.Title, started, ended, WorkoutStatus.Finished, "user",
                    0, 0, day.Exercises, day.Version, true);
                await store.UpdateAsync(userId, workout, ct);
                foreach (var (exercise, exerciseIndex) in day.Exercises.Select((exercise, index) => (exercise, index)))
                {
                    for (var set = 0; set < Math.Min(exercise.Sets, 3); set++)
                    {
                        var baseWeight = 20 + exerciseIndex * 12;
                        var weightKg = baseWeight + session * 2.5 + (set == 2 ? -2.5 : 0);
                        var reps = exercise.RepsMax - Math.Max(0, set - session);
                        await store.UpsertSetAsync(userId, id, new SetLog(
                            exerciseIndex, set, reps, weightKg, started.AddMinutes(exerciseIndex * 10 + set * 2), exercise.Id), ct);
                    }
                }
                created++;
            }
        }
        return new DemoResult(true, created, 0);
    }

    public async Task<DemoResult> ClearDemoAsync(string userId, CancellationToken ct)
    {
        if (await store.GetActiveAsync(userId, ct) is { IsDemo: true })
            throw new DomainException(409, "Finish or delete the active demo workout before clearing demo data.");

        var removed = 0;
        foreach (var workout in (await store.ListFinishedAsync(userId, ct)).Where(w => w.IsDemo).ToList())
        {
            await store.DeleteAsync(userId, workout, ct);
            removed++;
        }

        var old = await CurrentPlanAsync(userId, ct);
        var hasDemoPlan = old.Exercises.Any(e => e.IsDemo && !e.Deleted) || old.Days.Any(d => d.IsDemo && !d.Deleted);
        if (hasDemoPlan)
        {
            var exercises = old.Exercises.Select(e => e.IsDemo ? e with { Deleted = true } : e).ToList();
            var days = old.Days.Select(d => d.IsDemo ? d with { Deleted = true } : d).ToList();
            await SaveManagePlanAsync(userId, new ManagePlanRequest(old.Revision, exercises, days), ct);
        }
        return new DemoResult(false, 0, removed);
    }

    private static IReadOnlyList<ExerciseDef> DemoExercises() =>
    [
        new("demo-flat-press", "Demo Flat Chest Press", Tags: ["Chest"], IsDemo: true),
        new("demo-shoulder-press", "Demo Shoulder Press", Tags: ["Shoulders"], IsDemo: true),
        new("demo-pulldown", "Demo Lat Pulldown", Tags: ["Back"], IsDemo: true),
        new("demo-squat", "Demo Goblet Squat", Tags: ["Legs", "Compound"], IsDemo: true),
        new("demo-curl", "Demo Biceps Curl", Tags: ["Arms"], IsDemo: true),
    ];

    private static IReadOnlyList<DayTemplate> DemoDays(IReadOnlyDictionary<string, ExerciseDef> exercises)
    {
        static ExerciseTemplate Ex(IReadOnlyDictionary<string, ExerciseDef> byId, string id, int sets, int min, int max, int rest) =>
            new(id, byId[id].Name, sets, min, max, rest);

        return
        [
            new DayTemplate("demo-upper", "Demo Upper Body", "Demo – Upper Body",
            [
                Ex(exercises, "demo-flat-press", 3, 8, 12, 90),
                Ex(exercises, "demo-shoulder-press", 3, 8, 12, 90),
                Ex(exercises, "demo-pulldown", 3, 10, 14, 75),
            ], IsDemo: true),
            new DayTemplate("demo-lower-arms", "Demo Legs & Arms", "Demo – Legs & Arms",
            [
                Ex(exercises, "demo-squat", 3, 8, 12, 120),
                Ex(exercises, "demo-curl", 3, 10, 15, 60),
            ], IsDemo: true),
        ];
    }

    public async Task<WorkoutView?> GetActiveAsync(string userId, CancellationToken ct)
    {
        var w = await store.GetActiveAsync(userId, ct);
        return w is null ? null : new WorkoutView(w, await store.GetSetsAsync(userId, w.Id, ct));
    }

    /// <summary>All finished workouts (oldest first) with their sets; exercise names are resolved from the plan.</summary>
    public async Task<HistoryResponse> GetHistoryAsync(string userId, CancellationToken ct)
    {
        var workouts = await store.ListFinishedAsync(userId, ct);
        var byWorkout = (await store.GetAllSetsAsync(userId, ct)).ToLookup(s => s.WorkoutId);
        var result = new List<HistoryWorkout>();
        foreach (var w in workouts)
        {
            var exercises = w.Exercises;
            var sets = byWorkout[w.Id]
                .Where(s => s.Set.Exercise >= 0 && s.Set.Exercise < exercises.Count)
                .OrderBy(s => s.Set.Exercise).ThenBy(s => s.Set.Set)
                .Select(s => new HistorySet(s.Set.Exercise, exercises[s.Set.Exercise].Id, exercises[s.Set.Exercise].Name, s.Set.Set,
                    s.Set.Reps, s.Set.WeightKg, s.Set.LoggedAtUtc))
                .ToList();
            result.Add(new HistoryWorkout(w, sets));
        }
        return new HistoryResponse(result);
    }

    public Task<WorkoutView> StartAsync(string userId, string? templateId, CancellationToken ct) =>
        StartAsync(userId, templateId, null, ct);

    public async Task<WorkoutView> StartAsync(string userId, string? templateId, OfflineStartRequest? request, CancellationToken ct)
    {
        var clientReplay = request?.WorkoutId is not null;
        if (request?.WorkoutId is { Length: 0 or > 100 } ||
            (request?.WorkoutId is not null && request.WorkoutId.Any(c => !char.IsAsciiLetterOrDigit(c) && c != '-')))
            throw new DomainException(400, "Invalid workout ID.");

        if (clientReplay && await store.GetAsync(userId, request!.WorkoutId!, ct) is { } existing)
            return new WorkoutView(existing, await store.GetSetsAsync(userId, existing.Id, ct));

        ManagedPlan plan;
        if (clientReplay)
        {
            if (request!.PlanRevision is null || request.PlanRevision < 0)
                throw new DomainException(400, "planRevision is required for an offline workout.");
            plan = request.PlanRevision == 0
                ? DefaultPlan()
                : await store.GetPlanRevisionAsync(userId, request.PlanRevision.Value, ct)
                    ?? throw new DomainException(409, "The cached plan revision is no longer available. Refresh before retrying.");
        }
        else plan = await CurrentPlanAsync(userId, ct);

        var day = templateId is null ? null : VisibleDays(plan).FirstOrDefault(d => d.Id == templateId)
            ?? throw new DomainException(400, "Unknown workout template.");
        if (day is null) throw new DomainException(400, "templateId is required.");
        if (day.Exercises.Count == 0) throw new DomainException(400, "Add exercises to this workout before starting it.");
        if (request?.Exercises is not null && !request.Exercises.SequenceEqual(day.Exercises))
            throw new DomainException(409, "The cached workout differs from its saved plan revision.");
        if (await store.GetActiveAsync(userId, ct) is not null)
            throw new DomainException(409, "A workout is already active.");

        var started = request?.StartedAtUtc ?? clock.GetUtcNow();
        if (started > clock.GetUtcNow().AddMinutes(5))
            throw new DomainException(400, "Workout start time cannot be in the future.");
        var w = new Workout(request?.WorkoutId ?? Guid.NewGuid().ToString("N"), day.Id, day.Title, started,
            null, WorkoutStatus.Active, null, 0, 0, day.Exercises, day.Version, day.IsDemo);
        if (!await store.CreateAsync(userId, w, ct))
        {
            var raced = await store.GetAsync(userId, w.Id, ct);
            if (raced is not null) return new WorkoutView(raced, await store.GetSetsAsync(userId, raced.Id, ct));
            throw new DomainException(409, "A workout with this ID already exists.");
        }
        return new WorkoutView(w, []);
    }

    public async Task DeleteAsync(string userId, string id, CancellationToken ct)
    {
        var workout = await store.GetAsync(userId, id, ct) ?? throw new DomainException(404, "Workout not found.");
        await store.DeleteAsync(userId, workout, ct);
    }

    private async Task<Workout> GetActiveOwnedAsync(string userId, string id, CancellationToken ct)
    {
        var w = await store.GetAsync(userId, id, ct) ?? throw new DomainException(404, "Workout not found.");
        if (w.Status != WorkoutStatus.Active) throw new DomainException(409, "Workout is already finished.");
        return w;
    }

    public Task<SetLog> LogSetAsync(string userId, string id, int exercise, int set, int reps, double weightKg, CancellationToken ct) =>
        LogSetAsync(userId, id, exercise, set, reps, weightKg, null, ct);

    public async Task<SetLog> LogSetAsync(
        string userId, string id, int exercise, int set, int reps, double weightKg, DateTimeOffset? loggedAtUtc, CancellationToken ct)
    {
        var w = await GetActiveOwnedAsync(userId, id, ct);
        if (exercise < 0 || exercise >= w.Exercises.Count || set < 0 || set >= MaxSetsPerExercise)
            throw new DomainException(400, "Exercise or set index out of range.");
        if (reps < 0 || reps > MaxReps) throw new DomainException(400, $"reps must be 0–{MaxReps}.");
        if (double.IsNaN(weightKg) || weightKg < 0 || weightKg > MaxWeightKg || Math.Abs(weightKg * 4 - Math.Round(weightKg * 4)) > 1e-9)
            throw new DomainException(400, $"weightKg must be 0–{MaxWeightKg} in steps of 0.25.");

        var loggedAt = loggedAtUtc ?? clock.GetUtcNow();
        if (loggedAt < w.StartedAtUtc || loggedAt > clock.GetUtcNow().AddMinutes(5))
            throw new DomainException(400, "Set time must be within the workout.");
        var log = new SetLog(exercise, set, reps, weightKg, loggedAt, w.Exercises[exercise].Id);
        await store.UpsertSetAsync(userId, id, log, ct);
        return log;
    }

    public async Task<Workout> SetPositionAsync(string userId, string id, int exercise, int set, CancellationToken ct)
    {
        var w = await GetActiveOwnedAsync(userId, id, ct);
        if (exercise < 0 || exercise >= w.Exercises.Count || set < 0 || set >= MaxSetsPerExercise)
            throw new DomainException(400, "Exercise or set index out of range.");
        var updated = w with { CurrentExercise = exercise, CurrentSet = set };
        await store.UpdateAsync(userId, updated, ct);
        return updated;
    }

    /// <summary>User ends the workout: end time = now.</summary>
    public Task<WorkoutView> FinishAsync(string userId, string id, CancellationToken ct) =>
        FinishAsync(userId, id, null, ct);

    public async Task<WorkoutView> FinishAsync(string userId, string id, DateTimeOffset? endedAtUtc, CancellationToken ct)
    {
        var w = await store.GetAsync(userId, id, ct) ?? throw new DomainException(404, "Workout not found.");
        if (w.Status == WorkoutStatus.Finished)
            return new WorkoutView(w, await store.GetSetsAsync(userId, w.Id, ct));
        var ended = endedAtUtc ?? clock.GetUtcNow();
        if (ended < w.StartedAtUtc || ended > clock.GetUtcNow().AddMinutes(5))
            throw new DomainException(400, "Workout end time is invalid.");
        return await EndAsync(userId, w, ended, "user", ct);
    }

    /// <summary>Forgotten workout: end time = last logged set (or start if none).</summary>
    public async Task<WorkoutView> CloseAsync(string userId, string id, CancellationToken ct)
    {
        var w = await GetActiveOwnedAsync(userId, id, ct);
        var sets = await store.GetSetsAsync(userId, id, ct);
        var end = sets.Count > 0 ? sets.Max(s => s.LoggedAtUtc) : w.StartedAtUtc;
        return await EndAsync(userId, w, end, "auto", ct);
    }

    private async Task<WorkoutView> EndAsync(string userId, Workout w, DateTimeOffset end, string by, CancellationToken ct)
    {
        var done = w with { Status = WorkoutStatus.Finished, EndedAtUtc = end, EndedBy = by };
        await store.UpdateAsync(userId, done, ct);
        return new WorkoutView(done, await store.GetSetsAsync(userId, w.Id, ct));
    }
}
