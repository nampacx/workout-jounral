using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.Configuration;
using WorkoutJournal.Api.Auth;
using WorkoutJournal.Api.Plan;
using WorkoutJournal.Api.Services;

namespace WorkoutJournal.Api.Functions;

public sealed record SetBody(int Reps, double WeightKg, DateTimeOffset? LoggedAtUtc);
public sealed record StartBody(
    string? TemplateId,
    string? WorkoutId,
    DateTimeOffset? StartedAtUtc,
    int? PlanRevision,
    IReadOnlyList<ExerciseTemplate>? Exercises);
public sealed record PositionBody(int CurrentExercise, int CurrentSet);
public sealed record FinishBody(DateTimeOffset? EndedAtUtc);

public sealed class WorkoutFunctions(WorkoutService svc, IConfiguration config)
{
    private string RequiredRole => config["REQUIRED_ROLE"] ?? "athlete";

    private async Task<IActionResult> Run(HttpRequest req, Func<string, Task<IActionResult>> action)
    {
        var principal = ClientPrincipal.Parse(req.Headers[ClientPrincipal.HeaderName].FirstOrDefault());
        if (principal is null) return new UnauthorizedResult();
        if (!principal.IsInRole(RequiredRole)) return new ObjectResult(new { error = "Forbidden" }) { StatusCode = 403 };
        try
        {
            return await action(principal.UserId);
        }
        catch (DomainException e)
        {
            return new ObjectResult(new { error = e.Message }) { StatusCode = e.Status };
        }
    }

    private static async Task<T?> Body<T>(HttpRequest req, CancellationToken ct) where T : class
    {
        if (req.ContentLength == 0) return null;
        try { return await req.ReadFromJsonAsync<T>(ct); }
        catch (System.Text.Json.JsonException) { throw new DomainException(400, "Invalid JSON body."); }
    }

    [Function("Me")]
    public Task<IActionResult> Me([HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "me")] HttpRequest req) =>
        Run(req, _ =>
        {
            var p = ClientPrincipal.Parse(req.Headers[ClientPrincipal.HeaderName].FirstOrDefault())!;
            return Task.FromResult<IActionResult>(new OkObjectResult(new { name = p.UserDetails, userId = p.UserId }));
        });

    [Function("Templates")]
    public Task<IActionResult> Templates([HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "templates")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.GetTemplatesAsync(u, ct)));

    [Function("ManagePlanGet")]
    public Task<IActionResult> ManagePlanGet([HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "manage/plan")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.GetManagePlanAsync(u, ct)));

    [Function("ManagePlanSave")]
    public Task<IActionResult> ManagePlanSave([HttpTrigger(AuthorizationLevel.Anonymous, "put", Route = "manage/plan")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.SaveManagePlanAsync(u,
            await Body<ManagePlanRequest>(req, ct) ?? throw new DomainException(400, "Body required."), ct)));

    [Function("History")]
    public Task<IActionResult> History([HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "history")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.GetHistoryAsync(u, ct)));

    [Function("SeedDemoData")]
    public Task<IActionResult> SeedDemo([HttpTrigger(AuthorizationLevel.Anonymous, "post", Route = "demo")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.SeedDemoAsync(u, ct)));

    [Function("ClearDemoData")]
    public Task<IActionResult> ClearDemo([HttpTrigger(AuthorizationLevel.Anonymous, "delete", Route = "demo")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.ClearDemoAsync(u, ct)));

    [Function("ActiveWorkout")]
    public Task<IActionResult> Active([HttpTrigger(AuthorizationLevel.Anonymous, "get", Route = "workouts/active")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u => await svc.GetActiveAsync(u, ct) is { } v ? new OkObjectResult(v) : new NoContentResult());

    [Function("StartWorkout")]
    public Task<IActionResult> Start([HttpTrigger(AuthorizationLevel.Anonymous, "post", Route = "workouts")] HttpRequest req, CancellationToken ct) =>
        Run(req, async u =>
        {
            var b = await Body<StartBody>(req, ct);
            var offline = b?.WorkoutId is null ? null : new OfflineStartRequest(
                b.WorkoutId, b.StartedAtUtc, b.PlanRevision, b.Exercises);
            return new ObjectResult(await svc.StartAsync(u, b?.TemplateId, offline, ct)) { StatusCode = 201 };
        });

    [Function("DeleteWorkout")]
    public Task<IActionResult> Delete([HttpTrigger(AuthorizationLevel.Anonymous, "delete", Route = "workouts/{id}")] HttpRequest req,
        string id, CancellationToken ct) =>
        Run(req, async u =>
        {
            await svc.DeleteAsync(u, id, ct);
            return new NoContentResult();
        });

    [Function("LogSet")]
    public Task<IActionResult> LogSet([HttpTrigger(AuthorizationLevel.Anonymous, "put", Route = "workouts/{id}/sets/{exercise:int}/{set:int}")] HttpRequest req,
        string id, int exercise, int set, CancellationToken ct) =>
        Run(req, async u =>
        {
            var b = await Body<SetBody>(req, ct) ?? throw new DomainException(400, "Body required.");
            return new OkObjectResult(await svc.LogSetAsync(u, id, exercise, set, b.Reps, b.WeightKg, b.LoggedAtUtc, ct));
        });

    [Function("SetPosition")]
    public Task<IActionResult> Position([HttpTrigger(AuthorizationLevel.Anonymous, "patch", Route = "workouts/{id}")] HttpRequest req,
        string id, CancellationToken ct) =>
        Run(req, async u =>
        {
            var b = await Body<PositionBody>(req, ct) ?? throw new DomainException(400, "Body required.");
            return new OkObjectResult(await svc.SetPositionAsync(u, id, b.CurrentExercise, b.CurrentSet, ct));
        });

    [Function("FinishWorkout")]
    public Task<IActionResult> Finish([HttpTrigger(AuthorizationLevel.Anonymous, "post", Route = "workouts/{id}/finish")] HttpRequest req,
        string id, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.FinishAsync(
            u, id, (await Body<FinishBody>(req, ct))?.EndedAtUtc, ct)));

    [Function("CloseWorkout")]
    public Task<IActionResult> Close([HttpTrigger(AuthorizationLevel.Anonymous, "post", Route = "workouts/{id}/close")] HttpRequest req,
        string id, CancellationToken ct) =>
        Run(req, async u => new OkObjectResult(await svc.CloseAsync(u, id, ct)));
}
