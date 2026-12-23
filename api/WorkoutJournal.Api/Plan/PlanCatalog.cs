using System.Reflection;
using System.Text.Json;

namespace WorkoutJournal.Api.Plan;

// ── File format (embedded JSON): a catalog of exercises plus days that reference exercises by id ──
public sealed record ExerciseDef(
    string Id,
    string Name,
    bool Deleted = false,
    IReadOnlyList<string>? Tags = null,
    bool IsDemo = false);
public sealed record DayExerciseDef(string ExerciseId, int Sets, int RepsMin, int RepsMax, int RestSeconds);
public sealed record DayDef(string Id, string Name, string Title, IReadOnlyList<DayExerciseDef> Exercises);
public sealed record PlanFile(string Version, IReadOnlyList<ExerciseDef> Exercises, IReadOnlyList<DayDef> Days);

// ── Resolved view used by the API: an exercise's identity (Id) is stable, the name is display only ──
public sealed record ExerciseTemplate(string Id, string Name, int Sets, int RepsMin, int RepsMax, int RestSeconds);
public sealed record DayTemplate(
    string Id,
    string Name,
    string Title,
    IReadOnlyList<ExerciseTemplate> Exercises,
    int Version = 1,
    bool Deleted = false,
    bool IsDemo = false);
public sealed record TrainingPlan(string Version, IReadOnlyList<ExerciseDef> Exercises, IReadOnlyList<DayTemplate> Days);

public sealed class PlanCatalog
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public TrainingPlan Plan { get; }

    public PlanCatalog(TrainingPlan plan) => Plan = plan;

    /// <summary>Joins days with the exercise catalog; fails fast on duplicate or unknown ids.</summary>
    public static PlanCatalog FromFile(PlanFile file)
    {
        var byId = new Dictionary<string, ExerciseDef>();
        foreach (var e in file.Exercises)
            if (string.IsNullOrWhiteSpace(e.Id) || !byId.TryAdd(e.Id, e))
                throw new InvalidOperationException($"Duplicate or empty exercise id '{e.Id}'.");
        var days = file.Days.Select(d => new DayTemplate(d.Id, d.Name, d.Title, d.Exercises.Select(x =>
            byId.TryGetValue(x.ExerciseId, out var def)
                ? new ExerciseTemplate(def.Id, def.Name, x.Sets, x.RepsMin, x.RepsMax, x.RestSeconds)
                : throw new InvalidOperationException($"Day '{d.Id}' references unknown exercise '{x.ExerciseId}'.")).ToList())).ToList();
        return new PlanCatalog(new TrainingPlan(file.Version, file.Exercises, days));
    }

    public static PlanCatalog LoadEmbedded()
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("plan-v14.json")
            ?? throw new InvalidOperationException("plan-v14.json not embedded");
        var file = JsonSerializer.Deserialize<PlanFile>(s, Json)
            ?? throw new InvalidOperationException("invalid plan");
        return FromFile(file);
    }

    public DayTemplate? Find(string id) => Plan.Days.FirstOrDefault(d => d.Id == id);

    /// <summary>Day after the given one, wrapping around; first day when unknown.</summary>
    public string Next(string? lastTemplateId)
    {
        var idx = Plan.Days.ToList().FindIndex(d => d.Id == lastTemplateId);
        return Plan.Days[(idx + 1) % Plan.Days.Count].Id;
    }
}
