namespace WorkoutJournal.Api.Storage;

public interface IWorkoutStore
{
    Task<ManagedPlan?> GetPlanAsync(string userId, CancellationToken ct);
    Task<ManagedPlan?> GetPlanRevisionAsync(string userId, int revision, CancellationToken ct);
    Task<bool> SavePlanAsync(string userId, ManagedPlan plan, ManagedPlan previous, CancellationToken ct);
    Task<Workout?> GetActiveAsync(string userId, CancellationToken ct);
    Task<Workout?> GetAsync(string userId, string workoutId, CancellationToken ct);
    Task<Workout?> GetLastFinishedAsync(string userId, CancellationToken ct);
    Task<bool> CreateAsync(string userId, Workout workout, CancellationToken ct);
    Task UpdateAsync(string userId, Workout workout, CancellationToken ct);
    Task DeleteAsync(string userId, Workout workout, CancellationToken ct);
    Task<IReadOnlyList<SetLog>> GetSetsAsync(string userId, string workoutId, CancellationToken ct);
    Task<IReadOnlyList<Workout>> ListFinishedAsync(string userId, CancellationToken ct);
    Task<IReadOnlyList<WorkoutSet>> GetAllSetsAsync(string userId, CancellationToken ct);
    Task UpsertSetAsync(string userId, string workoutId, SetLog set, CancellationToken ct);
}
