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
    int CurrentSet);

public sealed record SetLog(int Exercise, int Set, int Reps, double WeightKg, DateTimeOffset LoggedAtUtc);
