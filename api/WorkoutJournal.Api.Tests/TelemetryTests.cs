using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.DependencyInjection;

namespace WorkoutJournal.Api.Tests;

public class TelemetryTests
{
    [Fact]
    public void Functions_application_insights_can_be_configured()
    {
        var services = new ServiceCollection();
        services.AddApplicationInsightsTelemetryWorkerService().ConfigureFunctionsApplicationInsights();
        using var provider = services.BuildServiceProvider();
    }
}
