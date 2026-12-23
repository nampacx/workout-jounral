using Azure;
using System.Text.Json;
using Azure.Data.Tables;
using WorkoutJournal.Api.Plan;

namespace WorkoutJournal.Api.Storage;

/// <summary>
/// Workouts: PK=userId, RK=inverted start ticks (newest first); Exercises = JSON snapshot of the workout's exercises.
/// SetLogs:  PK=userId|workoutId, RK=EE-SS (position within the workout); ExerciseId = stable exercise identity.
/// The user id always comes from the authenticated principal, never from request input.
/// </summary>
public sealed class TableWorkoutStore : IWorkoutStore
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly TableClient _workouts;
    private readonly TableClient _sets;
    private readonly TableClient _plans;

    public TableWorkoutStore(TableServiceClient service)
    {
        _workouts = service.GetTableClient("Workouts");
        _sets = service.GetTableClient("SetLogs");
        _plans = service.GetTableClient("WorkoutPlans");
    }

    public async Task EnsureTablesAsync(CancellationToken ct = default)
    {
        await _workouts.CreateIfNotExistsAsync(ct);
        await _sets.CreateIfNotExistsAsync(ct);
        await _plans.CreateIfNotExistsAsync(ct);
    }

    public async Task<ManagedPlan?> GetPlanAsync(string userId, CancellationToken ct)
    {
        var row = await _plans.GetEntityIfExistsAsync<TableEntity>(userId, "head", cancellationToken: ct);
        var entity = row.HasValue ? row.Value! : null;
        return entity?.GetString("Plan") is { } json ? JsonSerializer.Deserialize<ManagedPlan>(json, Json) : null;
    }

    public async Task<ManagedPlan?> GetPlanRevisionAsync(string userId, int revision, CancellationToken ct)
    {
        var row = await _plans.GetEntityIfExistsAsync<TableEntity>(
            userId, $"revision-{revision:D10}", cancellationToken: ct);
        var entity = row.HasValue ? row.Value! : null;
        return entity?.GetString("Plan") is { } json ? JsonSerializer.Deserialize<ManagedPlan>(json, Json) : null;
    }

    public async Task<bool> SavePlanAsync(string userId, ManagedPlan plan, ManagedPlan previous, CancellationToken ct)
    {
        var head = await _plans.GetEntityIfExistsAsync<TableEntity>(userId, "head", cancellationToken: ct);
        var current = head.HasValue ? head.Value! : null;
        if ((current?.GetInt32("Revision") ?? 0) != previous.Revision) return false;
        var json = JsonSerializer.Serialize(plan, Json);
        // Azure Tables limits each string property to 64 KiB (UTF-16).
        if (json.Length > 30000) throw new Services.DomainException(400, "Plan is too large.");
        var next = new TableEntity(userId, "head") { ["Revision"] = plan.Revision, ["Plan"] = json };
        var revision = new TableEntity(userId, $"revision-{plan.Revision:D10}") { ["Revision"] = plan.Revision, ["Plan"] = json };
        try
        {
            var actions = new List<TableTransactionAction>
            {
                new TableTransactionAction(TableTransactionActionType.Add, revision),
                current is not null
                    ? new TableTransactionAction(TableTransactionActionType.UpdateReplace, next, current.ETag)
                    : new TableTransactionAction(TableTransactionActionType.Add, next)
            };
            if (!head.HasValue) actions.Add(new TableTransactionAction(TableTransactionActionType.Add,
                new TableEntity(userId, "revision-0000000000") { ["Revision"] = 0, ["Plan"] = JsonSerializer.Serialize(previous, Json) }));
            await _plans.SubmitTransactionAsync(actions, ct);
            return true;
        }
        catch (RequestFailedException e) when (e.Status is 409 or 412) { return false; }
    }

    private static string WorkoutRowKey(DateTimeOffset started) =>
        (DateTime.MaxValue.Ticks - started.UtcTicks).ToString("D19");

    private static string SetPartition(string userId, string workoutId) => $"{userId}|{workoutId}";

    private static TableEntity ToEntity(string userId, Workout w) => new(userId, WorkoutRowKey(w.StartedAtUtc))
    {
        ["WorkoutId"] = w.Id,
        ["TemplateId"] = w.TemplateId,
        ["TemplateVersion"] = w.TemplateVersion,
        ["TemplateName"] = w.TemplateName,
        ["StartedAtUtc"] = w.StartedAtUtc,
        ["EndedAtUtc"] = w.EndedAtUtc,
        ["Status"] = w.Status,
        ["EndedBy"] = w.EndedBy,
        ["CurrentExercise"] = w.CurrentExercise,
        ["CurrentSet"] = w.CurrentSet,
        ["Exercises"] = JsonSerializer.Serialize(w.Exercises, Json),
        ["IsDemo"] = w.IsDemo,
    };

    private static Workout FromEntity(TableEntity e) => new(
        e.GetString("WorkoutId"),
        e.GetString("TemplateId"),
        e.GetString("TemplateName"),
        e.GetDateTimeOffset("StartedAtUtc") ?? default,
        e.GetDateTimeOffset("EndedAtUtc"),
        e.GetString("Status"),
        e.GetString("EndedBy"),
        e.GetInt32("CurrentExercise") ?? 0,
        e.GetInt32("CurrentSet") ?? 0,
        e.GetString("Exercises") is { Length: > 0 } json
            ? JsonSerializer.Deserialize<List<ExerciseTemplate>>(json, Json) ?? []
            : [],
        e.GetInt32("TemplateVersion") ?? 1,
        e.GetBoolean("IsDemo") ?? false);

    private async Task<Workout?> FirstAsync(string filter, CancellationToken ct)
    {
        await foreach (var e in _workouts.QueryAsync<TableEntity>(filter, maxPerPage: 1, cancellationToken: ct))
            return FromEntity(e);
        return null;
    }

    private static string Pk(string userId) => $"PartitionKey eq '{Escape(userId)}'";
    private static string Escape(string v) => v.Replace("'", "''");

    public Task<Workout?> GetActiveAsync(string userId, CancellationToken ct) =>
        FirstAsync($"{Pk(userId)} and Status eq '{WorkoutStatus.Active}'", ct);

    public Task<Workout?> GetAsync(string userId, string workoutId, CancellationToken ct) =>
        FirstAsync($"{Pk(userId)} and WorkoutId eq '{Escape(workoutId)}'", ct);

    public Task<Workout?> GetLastFinishedAsync(string userId, CancellationToken ct) =>
        FirstAsync($"{Pk(userId)} and Status eq '{WorkoutStatus.Finished}'", ct);

    public async Task<bool> CreateAsync(string userId, Workout workout, CancellationToken ct)
    {
        try
        {
            await _workouts.AddEntityAsync(ToEntity(userId, workout), ct);
            return true;
        }
        catch (RequestFailedException e) when (e.Status == 409)
        {
            return false;
        }
    }

    public async Task UpdateAsync(string userId, Workout workout, CancellationToken ct) =>
        await _workouts.UpsertEntityAsync(ToEntity(userId, workout), TableUpdateMode.Replace, ct);

    public async Task DeleteAsync(string userId, Workout workout, CancellationToken ct)
    {
        // Delete sets first so a failed request can be retried while the workout remains visible.
        var partition = SetPartition(userId, workout.Id);
        var filter = $"PartitionKey eq '{Escape(partition)}'";
        await foreach (var e in _sets.QueryAsync<TableEntity>(filter, cancellationToken: ct))
            await _sets.DeleteEntityAsync(partition, e.RowKey, cancellationToken: ct);
        await _workouts.DeleteEntityAsync(userId, WorkoutRowKey(workout.StartedAtUtc), cancellationToken: ct);
    }

    private static SetLog SetFromEntity(TableEntity e) => new(
        e.GetInt32("Exercise") ?? 0, e.GetInt32("Set") ?? 0, e.GetInt32("Reps") ?? 0,
        e.GetDouble("WeightKg") ?? 0, e.GetDateTimeOffset("LoggedAtUtc") ?? default, e.GetString("ExerciseId") ?? "");

    public async Task<IReadOnlyList<SetLog>> GetSetsAsync(string userId, string workoutId, CancellationToken ct)
    {
        var list = new List<SetLog>();
        var pk = Escape(SetPartition(userId, workoutId));
        await foreach (var e in _sets.QueryAsync<TableEntity>($"PartitionKey eq '{pk}'", cancellationToken: ct))
            list.Add(SetFromEntity(e));
        return list.OrderBy(s => s.Exercise).ThenBy(s => s.Set).ToList();
    }

    public async Task<IReadOnlyList<Workout>> ListFinishedAsync(string userId, CancellationToken ct)
    {
        var list = new List<Workout>();
        await foreach (var e in _workouts.QueryAsync<TableEntity>($"{Pk(userId)} and Status eq '{WorkoutStatus.Finished}'", cancellationToken: ct))
            list.Add(FromEntity(e));
        return list.OrderBy(w => w.StartedAtUtc).ToList();
    }

    /// <summary>All set logs of the user: one range query over the partitions "userId|*" ('}' sorts right after '|').</summary>
    public async Task<IReadOnlyList<WorkoutSet>> GetAllSetsAsync(string userId, CancellationToken ct)
    {
        var prefix = userId + "|";
        var filter = $"PartitionKey ge '{Escape(prefix)}' and PartitionKey lt '{Escape(userId + "}")}'";
        var list = new List<WorkoutSet>();
        await foreach (var e in _sets.QueryAsync<TableEntity>(filter, cancellationToken: ct))
        {
            // Defence in depth: never hand out rows of another user, whatever the range returned.
            if (!e.PartitionKey.StartsWith(prefix, StringComparison.Ordinal)) continue;
            list.Add(new WorkoutSet(e.PartitionKey[prefix.Length..], SetFromEntity(e)));
        }
        return list;
    }

    public async Task UpsertSetAsync(string userId, string workoutId, SetLog s, CancellationToken ct) =>
        await _sets.UpsertEntityAsync(new TableEntity(SetPartition(userId, workoutId), $"{s.Exercise:00}-{s.Set:00}")
        {
            ["Exercise"] = s.Exercise,
            ["Set"] = s.Set,
            ["ExerciseId"] = s.ExerciseId,
            ["Reps"] = s.Reps,
            ["WeightKg"] = s.WeightKg,
            ["LoggedAtUtc"] = s.LoggedAtUtc,
        }, TableUpdateMode.Replace, ct);
}
