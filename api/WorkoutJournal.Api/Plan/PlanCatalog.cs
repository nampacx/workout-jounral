using System.Reflection;
using System.Text.Json;

namespace WorkoutJournal.Api.Plan;

public sealed record ExerciseTemplate(string Name, int Sets, int RepsMin, int RepsMax, int RestSeconds);
public sealed record DayTemplate(string Id, string Name, string Title, IReadOnlyList<ExerciseTemplate> Exercises);
public sealed record TrainingPlan(string Version, IReadOnlyList<DayTemplate> Days);

public sealed class PlanCatalog
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public TrainingPlan Plan { get; }

    public PlanCatalog(TrainingPlan plan) => Plan = plan;

    public static PlanCatalog LoadEmbedded()
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("plan-v14.json")
            ?? throw new InvalidOperationException("plan-v14.json not embedded");
        var plan = JsonSerializer.Deserialize<TrainingPlan>(s, Json)
            ?? throw new InvalidOperationException("invalid plan");
        return new PlanCatalog(plan);
    }

    public DayTemplate? Find(string id) => Plan.Days.FirstOrDefault(d => d.Id == id);

    /// <summary>Day after the given one, wrapping around; first day when unknown.</summary>
    public string Next(string? lastTemplateId)
    {
        var idx = Plan.Days.ToList().FindIndex(d => d.Id == lastTemplateId);
        return Plan.Days[(idx + 1) % Plan.Days.Count].Id;
    }
}
