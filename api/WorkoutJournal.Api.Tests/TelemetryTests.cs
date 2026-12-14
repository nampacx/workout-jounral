using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using OpenTelemetry;
using OpenTelemetry.Logs;
using OpenTelemetry.Trace;
using WorkoutJournal.Api.Telemetry;

namespace WorkoutJournal.Api.Tests;

public class TelemetryTests
{
    [Fact]
    public async Task Worker_telemetry_captures_logs_and_traces_without_a_connection_string()
    {
        var logs = new List<LogRecord>();
        var traces = new List<Activity>();
        var builder = Host.CreateApplicationBuilder();
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["APPLICATIONINSIGHTS_CONNECTION_STRING"] = ""
        });
        builder.Services.AddWorkoutTelemetry(builder.Configuration)
            .WithTracing(tracing => tracing.AddSource("WorkoutJournal.Test").AddInMemoryExporter(traces))
            .WithLogging(logging => logging.AddInMemoryExporter(logs));

        using var host = builder.Build();
        await host.StartAsync();
        using (var source = new ActivitySource("WorkoutJournal.Test"))
        using (var activity = source.StartActivity("test-workout"))
        {
            Assert.NotNull(activity);
            host.Services.GetRequiredService<ILogger<TelemetryTests>>().LogWarning("Test workout log");
        }
        await host.StopAsync();

        Assert.Contains(logs, entry => entry.FormattedMessage == "Test workout log" || entry.Body == "Test workout log");
        Assert.Contains(traces, trace => trace.DisplayName == "test-workout");
        Assert.Contains(host.Services.GetRequiredService<IOptions<WorkerOptions>>().Value.Capabilities,
            capability => capability.Key.Contains("OpenTelemetry", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public async Task Worker_telemetry_captures_outgoing_http_dependencies()
    {
        var traces = new List<Activity>();
        var builder = Host.CreateApplicationBuilder();
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["APPLICATIONINSIGHTS_CONNECTION_STRING"] = ""
        });
        builder.Services.AddWorkoutTelemetry(builder.Configuration)
            .WithTracing(tracing => tracing.AddInMemoryExporter(traces));
        using var host = builder.Build();
        await host.StartAsync();
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        try
        {
            var port = ((IPEndPoint)listener.LocalEndpoint).Port;
            using var client = new HttpClient(new HttpClientHandler { UseProxy = false });
            var request = client.GetAsync($"http://127.0.0.1:{port}/workout-test");
            using var connection = await listener.AcceptTcpClientAsync().WaitAsync(TimeSpan.FromSeconds(5));
            using var stream = connection.GetStream();
            await stream.WriteAsync(Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"));
            using var response = await request.WaitAsync(TimeSpan.FromSeconds(5));
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }
        finally { listener.Stop(); }
        await host.StopAsync();
        Assert.Contains(traces, trace => trace.Kind == ActivityKind.Client && trace.Source.Name == "System.Net.Http");
    }

    [Fact]
    public async Task Azure_sdk_activity_sources_are_collected()
    {
        var traces = new List<Activity>();
        var builder = Host.CreateApplicationBuilder();
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["APPLICATIONINSIGHTS_CONNECTION_STRING"] = ""
        });
        builder.Services.AddWorkoutTelemetry(builder.Configuration)
            .WithTracing(tracing => tracing.AddInMemoryExporter(traces));
        using var host = builder.Build();
        await host.StartAsync();
        using (var source = new ActivitySource("Azure.Core"))
        using (var activity = source.StartActivity("table-request"))
        {
            Assert.NotNull(activity);
            activity.SetTag("az.namespace", "Microsoft.Storage");
        }
        await host.StopAsync();
        Assert.Contains(traces, trace => trace.DisplayName == "table-request");
    }

    [Fact]
    public async Task Azure_monitor_exporter_can_start_with_a_connection_string()
    {
        var builder = Host.CreateApplicationBuilder();
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["APPLICATIONINSIGHTS_CONNECTION_STRING"] = "InstrumentationKey=00000000-0000-0000-0000-000000000001;IngestionEndpoint=http://127.0.0.1:43199/"
        });
        builder.Services.AddWorkoutTelemetry(builder.Configuration);
        using var host = builder.Build();
        await host.StartAsync();
        await host.StopAsync();
    }
}
