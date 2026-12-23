using WorkoutJournal.Api.Plan;

namespace WorkoutJournal.Api.Storage;

public static class WorkoutStatus
{
    public const string Active = "active";
    public const string Finished = "finished";
}

public sealed record Workout(
    string Id,
    string TemplateId,
    string TemplateName,
    DateTimeOffset StartedAtUtc,
    DateTimeOffset? EndedAtUtc,
    string Status,
    string? EndedBy,
    int CurrentExercise,
    int CurrentSet,
    // Snapshot of the exercises taken when the workout started: history never depends on later plan edits.
    IReadOnlyList<ExerciseTemplate> Exercises,
    int TemplateVersion = 1,
    bool IsDemo = false);

/// <summary>Exercise = position within the workout; ExerciseId = stable identity of the exercise.</summary>
public sealed record SetLog(int Exercise, int Set, int Reps, double WeightKg, DateTimeOffset LoggedAtUtc, string ExerciseId = "");

/// <summary>A set log together with the workout it belongs to (used for history queries).</summary>
public sealed record WorkoutSet(string WorkoutId, SetLog Set);
