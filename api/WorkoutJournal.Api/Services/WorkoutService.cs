using WorkoutJournal.Api.Plan;
using WorkoutJournal.Api.Storage;

namespace WorkoutJournal.Api.Services;

public sealed class DomainException(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}

public sealed record TemplatesResponse(string Version, string SuggestedTemplateId, IReadOnlyList<DayTemplate> Days, IReadOnlyList<ExerciseDef> Exercises);
public sealed record WorkoutView(Workout Workout, IReadOnlyList<SetLog> Sets);
public sealed record HistorySet(int Exercise, string ExerciseId, string Name, int Set, int Reps, double WeightKg, DateTimeOffset LoggedAtUtc);
public sealed record HistoryWorkout(Workout Workout, IReadOnlyList<HistorySet> Sets);
public sealed record HistoryResponse(IReadOnlyList<HistoryWorkout> Workouts);

public sealed class WorkoutService(IWorkoutStore store, PlanCatalog catalog, TimeProvider clock)
{
    public const int MaxReps = 100;
    public const double MaxWeightKg = 1000;
    /// <summary>Upper bound of sets per exercise; the plan's set count is only the default (ramps / 1RM tests need more).</summary>
    public const int MaxSetsPerExercise = 12;

    public async Task<TemplatesResponse> GetTemplatesAsync(string userId, CancellationToken ct)
    {
        var last = await store.GetLastFinishedAsync(userId, ct);
        return new TemplatesResponse(catalog.Plan.Version, catalog.Next(last?.TemplateId), catalog.Plan.Days, catalog.Plan.Exercises);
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

    public async Task<WorkoutView> StartAsync(string userId, string? templateId, CancellationToken ct)
    {
        var day = templateId is null ? null : catalog.Find(templateId)
            ?? throw new DomainException(400, "Unknown workout template.");
        if (day is null) throw new DomainException(400, "templateId is required.");
        if (await store.GetActiveAsync(userId, ct) is not null)
            throw new DomainException(409, "A workout is already active.");

        var w = new Workout(Guid.NewGuid().ToString("N"), day.Id, day.Title, clock.GetUtcNow(),
            null, WorkoutStatus.Active, null, 0, 0, day.Exercises);
        await store.CreateAsync(userId, w, ct);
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

    public async Task<SetLog> LogSetAsync(string userId, string id, int exercise, int set, int reps, double weightKg, CancellationToken ct)
    {
        var w = await GetActiveOwnedAsync(userId, id, ct);
        if (exercise < 0 || exercise >= w.Exercises.Count || set < 0 || set >= MaxSetsPerExercise)
            throw new DomainException(400, "Exercise or set index out of range.");
        if (reps < 0 || reps > MaxReps) throw new DomainException(400, $"reps must be 0–{MaxReps}.");
        if (double.IsNaN(weightKg) || weightKg < 0 || weightKg > MaxWeightKg || Math.Abs(weightKg * 4 - Math.Round(weightKg * 4)) > 1e-9)
            throw new DomainException(400, $"weightKg must be 0–{MaxWeightKg} in steps of 0.25.");

        var log = new SetLog(exercise, set, reps, weightKg, clock.GetUtcNow(), w.Exercises[exercise].Id);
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
    public async Task<WorkoutView> FinishAsync(string userId, string id, CancellationToken ct)
    {
        var w = await GetActiveOwnedAsync(userId, id, ct);
        return await EndAsync(userId, w, clock.GetUtcNow(), "user", ct);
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
