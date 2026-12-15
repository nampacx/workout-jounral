# 🔧 Operations and monitoring

## 💶 Costs

| Resource | Approximate cost |
|---|---:|
| Static Web Apps **Standard** | About USD 9/month; this is the main cost and is required for the selected Entra registration, linked Function App, and managed identity features |
| Function App, Flex Consumption (512 MB, up to 10 instances) | Usually covered by the monthly free grant |
| Storage (LRS tables) | A few cents |
| Log Analytics / Application Insights | Intended to remain in the free tier with a 0.1 GB/day cap |

Provisioning creates a budget alert for the resource group. The default is 15/month, or the value of `MONTHLY_BUDGET_EUR` when configured.

Azure pricing and free-grant terms can change, so verify current costs for your region and subscription before deploying.

## 📡 Monitoring

The Functions host and .NET worker use OpenTelemetry and export to the existing Application Insights resource. Bicep supplies `APPLICATIONINSIGHTS_CONNECTION_STRING` to control the host and worker Azure Monitor exporters.

Without that setting, the local worker starts without an Azure exporter while normal console logs remain available. For local export, place the connection string only in the ignored `api/WorkoutJournal.Api/local.settings.json`. Never commit it.

The pipeline includes:

- Worker logs
- Functions request and invocation telemetry
- Outgoing HTTP dependencies
- Azure SDK activity instrumentation

Use Application Insights **Logs** to inspect tables such as `traces`, `requests`, and `dependencies`, then correlate related events by operation ID. Logging levels still determine which messages are emitted.

The legacy `logging.applicationInsights` settings and adaptive sampling do not apply when the Functions host runs in OpenTelemetry mode. If traffic exceeds the desired volume, configure OpenTelemetry sampling explicitly. Enabling host OpenTelemetry also disables Azure portal log streaming; see the [Functions OpenTelemetry guide](https://learn.microsoft.com/azure/azure-functions/opentelemetry-howto).

## Continuous integration

`.github/workflows/ci.yml` runs on pushes and pull requests and `.github/workflows/codeql.yml` runs CodeQL analysis on pull requests, pushes to `main`, and weekly. These workflows report results but are not configured as mandatory merge gates for this single-maintainer repository. CI performs:

- Web tests and production build
- `npm audit` for production dependencies
- API tests against Azurite
- The CodeQL workflow separately scans JavaScript/TypeScript and C# after building both projects

Dependabot checks npm, NuGet, and GitHub Actions dependencies weekly.

After the first deployment, verify that the Function App is not directly reachable:

```bash
curl -i -H 'x-ms-client-principal: e30=' \
  https://<function-app>.azurewebsites.net/api/templates
```

The request should return `401` or `403`.

## 🧹 Purge workout data

After deploying a storage-format change, or to start over, run:

```bash
./scripts/purge-data.sh
```

The script reads the storage account from `azd`, requires the **Storage Table Data Contributor** role, asks you to type the account name, then deletes and recreates the workout and set tables. Saved plans remain. This action is irreversible.
