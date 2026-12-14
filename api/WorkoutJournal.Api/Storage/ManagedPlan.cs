using WorkoutJournal.Api.Plan;

namespace WorkoutJournal.Api.Storage;

// Each saved revision is immutable. Deleted identities remain reserved, even when no sets exist yet.
public sealed record ManagedPlan(int Revision, IReadOnlyList<ExerciseDef> Exercises, IReadOnlyList<DayTemplate> Days);
