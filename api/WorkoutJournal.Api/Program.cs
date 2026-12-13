using Azure.Data.Tables;
using Azure.Identity;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using WorkoutJournal.Api.Plan;
using WorkoutJournal.Api.Services;
using WorkoutJournal.Api.Storage;

using Microsoft.Azure.Functions.Worker.Builder;
var builder = FunctionsApplication.CreateBuilder(args);
builder.ConfigureFunctionsWebApplication();
builder.Services.AddApplicationInsightsTelemetryWorkerService().ConfigureFunctionsApplicationInsights();

builder.Services.AddSingleton(PlanCatalog.LoadEmbedded());
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddSingleton(sp =>
{
    var cfg = sp.GetRequiredService<IConfiguration>();
    // Local dev: connection string (Azurite). Azure: managed identity against the table endpoint.
    var conn = cfg["TABLE_STORAGE_CONNECTION"];
    if (!string.IsNullOrEmpty(conn)) return new TableServiceClient(conn);
    var endpoint = cfg["TABLE_STORAGE_ENDPOINT"]
        ?? throw new InvalidOperationException("TABLE_STORAGE_ENDPOINT not configured");
    return new TableServiceClient(new Uri(endpoint), new DefaultAzureCredential());
});
builder.Services.AddSingleton<TableWorkoutStore>();
builder.Services.AddSingleton<IWorkoutStore>(sp => sp.GetRequiredService<TableWorkoutStore>());
builder.Services.AddSingleton<WorkoutService>();

var host = builder.Build();
// Tables are created by infra in Azure; this is a no-op there and convenient locally.
try { await host.Services.GetRequiredService<TableWorkoutStore>().EnsureTablesAsync(); }
catch (Exception e) { host.Services.GetRequiredService<ILoggerFactory>().CreateLogger("startup").LogWarning(e, "Table check failed"); }
host.Run();
