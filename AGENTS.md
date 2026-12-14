# Repository instructions

- API telemetry uses OpenTelemetry for both the Azure Functions host and isolated worker. Export to the existing Application Insights resource via `APPLICATIONINSIGHTS_CONNECTION_STRING`; never commit connection strings.
- Keep `host.json` in OpenTelemetry mode and configure worker telemetry through `TelemetryConfiguration.AddWorkoutTelemetry`. Do not reintroduce the legacy Functions Application Insights integration or `Microsoft.ApplicationInsights.WorkerService` alongside it.
- When changing telemetry, preserve correlated logs/traces, outgoing HTTP dependencies, and Azure SDK activity instrumentation; update the in-memory telemetry tests and the Monitoring section in README. Legacy `logging.applicationInsights` sampling settings do not apply in OpenTelemetry mode.
- Run `dotnet restore api/WorkoutJournal.Api/WorkoutJournal.Api.csproj` before `dotnet test api --configuration Release`; run Azurite with `REQUIRE_AZURITE=1` to exercise storage integration tests. Run `npm test` and `SWA_ALLOW_NO_TENANT=1 npm run build` in `web` for web changes.
