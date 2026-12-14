# Workout Journal

Personal workout logger (Trainingsplan v14, 5-day split). React + Vite SPA on **Azure Static Web Apps**,
**.NET 11 isolated Azure Functions** API, **Azure Table Storage**. Deployed with `azd`.

```
Browser ─► Static Web App (Standard, Entra sign-in, role "athlete")
              └─ /api/* proxy ─► Function App (Flex Consumption, managed identity)
                                     └─► Storage account (Tables: Workouts, SetLogs; no shared keys)
```

## Cost (approx.)
| Resource | Cost |
|---|---|
| Static Web Apps **Standard** | ~$9/month (the only real cost; required for custom Entra registration, linked Function App, managed identity) |
| Function App, Flex Consumption (512 MB, ≤10 instances) | ~$0 (monthly free grant) |
| Storage (LRS, tables) | cents |
| Log Analytics / App Insights | within free tier (daily cap 0.1 GB) |

A budget alert (default 15/month) is created for the resource group.

## Security model
- Entra ID sign-in via a **single-tenant** app registration (only your tenant's accounts can sign in).
- Access additionally requires the SWA role `athlete`, granted by invitation. Enforced in `staticwebapp.config.json` **and** re-checked in the API.
- The Function App only accepts traffic proxied by the SWA ("Azure Static Web Apps (Linked)" identity provider); no CORS.
- API uses a managed identity; storage has shared-key access and public blob access disabled. No secrets in the repo; the only secret is the Entra client secret, stored as an SWA app setting.
- All data is partitioned by the signed-in user id taken from the SWA principal, never from request input.
- CSP and other security headers set via `staticwebapp.config.json`.

## Deploy
Prerequisites: `azd`, `az` (logged in: `az login`), Node 26 LTS, .NET 11 SDK, on Windows also PowerShell 7 and Git for Windows, permission to create app registrations.

```bash
azd auth login
azd env new workout-journal
azd env set AZURE_LOCATION westeurope
azd env set BUDGET_CONTACT_EMAIL you@example.com
azd env set ALLOWED_USER_EMAIL you@your-tenant.com   # must be a member/guest of your Entra tenant
azd up
```

`azd up` provisions the infra, runs `hooks/postprovision.sh` (creates the Entra app registration, stores the client
secret in the SWA, prints a one-time **invitation link**), then deploys API and web
(provisioning runs first because the web build needs the `AZURE_TENANT_ID` output).
**Open the invitation link once while signed in as that user** – this assigns the `athlete` role.
Afterwards just open the app URL (`azd env get-value WEB_URI`).

Notes
- The client secret is valid 2 years; rotate with `az ad app credential reset` and update the SWA setting `AAD_CLIENT_SECRET`.
- Personal Microsoft accounts (e.g. @outlook.com) can only sign in if invited as **guests** to your tenant.
- If Flex Consumption cannot be linked as SWA backend in your region, switch `modules/functionapp.bicep` to a Y1 Linux Consumption plan.

## Develop locally
```bash
# 1. storage emulator
npx azurite-table --silent
# 2. API (needs Azure Functions Core Tools v4); local.settings.json is git-ignored, create it from the sample
cd api/WorkoutJournal.Api && cp -n local.settings.sample.json local.settings.json && func start
# 3. web (+ SWA CLI emulates auth; create a user with role "athlete" in its login form)
cd web && npm ci && npm run dev          # or: npx @azure/static-web-apps-cli start http://localhost:5173 --api-location http://localhost:7071
```
Tests: `dotnet restore api/WorkoutJournal.Api/WorkoutJournal.Api.csproj` then `cd api && dotnet test` (integration test uses Azurite on port 10002 if running) and `cd web && npm test`.
Local web builds need `SWA_ALLOW_NO_TENANT=1 npm run build` (on deploy it comes from the provisioning output).

## Monitoring
The Functions host and .NET worker use OpenTelemetry and export to the existing Application Insights resource.
Bicep supplies `APPLICATIONINSIGHTS_CONNECTION_STRING`; it controls the host and worker Azure Monitor exporters.
Without it, the local worker starts without an Azure exporter; normal console logs remain available. Set it in the
ignored `api/WorkoutJournal.Api/local.settings.json` to send local telemetry to a test resource. Never commit it.

Worker logs, Functions traces, outgoing HTTP dependencies, and Azure SDK calls use the OpenTelemetry pipeline; the Functions host
produces request/invocation telemetry. In Application Insights, check **Logs** (for example `traces`, `requests`, and
`dependencies`) and correlate by operation ID after deployment. Logging levels still filter which messages are sent.
The old `logging.applicationInsights` settings and its adaptive sampling no longer apply in OpenTelemetry host mode;
review volume and configure OpenTelemetry sampling explicitly if needed (the Log Analytics daily cap remains in place).
Enabling host OpenTelemetry also disables Azure portal log streaming. See the [Functions OpenTelemetry guide](https://learn.microsoft.com/azure/azure-functions/opentelemetry-howto).

## Deployment pipeline (GitHub Actions)
`.github/workflows/deploy.yml` runs on every push to `main` (or manually): CI → **approval of the `production` environment** → `azd provision` → `azd deploy`.
Login uses a federated credential (OIDC), no secrets are stored. One-time setup:
1. Deploy once locally with `azd up` (this creates the Entra app registration and role invitation; CI skips that step via `SKIP_ENTRA_SETUP=true`).
2. `azd pipeline config --provider github` – creates the service principal + federated credential and sets the repo variables
   `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_ENV_NAME`, `AZURE_LOCATION`. Give the principal *Contributor* **and** *User Access Administrator* (the infra assigns roles) on the subscription.
3. Add repo variables `BUDGET_CONTACT_EMAIL` (and optionally `MONTHLY_BUDGET_EUR`).
4. GitHub → Settings → Environments → **production**: add *Required reviewers* (and limit deployments to the `main` branch). The federated credential must also trust `repo:<owner>/<repo>:environment:production`
   (`az ad app federated-credential create --id <AZURE_CLIENT_ID> --parameters '{"name":"gh-production","issuer":"https://token.actions.githubusercontent.com","subject":"repo:<owner>/<repo>:environment:production","audiences":["api://AzureADTokenExchange"]}'`).

## CI
`.github/workflows/ci.yml` runs web tests, build and `npm audit` (production deps) and the API tests against an Azurite emulator on every push/PR; Dependabot updates npm, NuGet and Actions weekly.
After the first deploy, check that the Function App is not reachable directly: `curl -i -H 'x-ms-client-principal: e30=' https://<func-app>.azurewebsites.net/api/templates` must return 401/403.

## API (all require role `athlete`)
`GET /api/templates` · `GET /api/workouts/active` · `POST /api/workouts {templateId}` ·
`PUT /api/workouts/{id}/sets/{exercise}/{set} {reps, weightKg}` · `PATCH /api/workouts/{id} {currentExercise,currentSet}` ·
`POST /api/workouts/{id}/finish` (end = now) · `POST /api/workouts/{id}/close` (forgotten workout: end = last logged set).
`GET /api/history` returns all finished workouts with their sets (exercise names resolved from the plan) for the analysis views.
Start/end timestamps are always set server-side (UTC). Sets beyond the plan are allowed (up to 12 per exercise) for ramps / 1RM tests.

## Data model
Exercise identity is the stable **`exerciseId`** (a slug from the exercise catalog in `plan-v14.json`); names are display only.
Days reference exercises from the catalog, so the same exercise can be reused in any workout (also future custom ones).
When a workout starts, its exercises are **snapshotted** onto the workout, so history never changes when the plan is edited later.

```mermaid
erDiagram
    EXERCISE ||--o{ DAY_EXERCISE : "used in"
    DAY ||--|{ DAY_EXERCISE : contains
    DAY ||--o{ WORKOUT : "started as"
    WORKOUT ||--|{ SET_LOG : has
    EXERCISE ||--o{ SET_LOG : "logged as (exerciseId)"

    EXERCISE {
        string id PK "stable slug, e.g. deadlift"
        string name "display only"
    }
    DAY {
        string id PK "day1..day5"
        string name
        string title
    }
    DAY_EXERCISE {
        string exerciseId FK
        int sets
        int repsMin
        int repsMax
        int restSeconds
    }
    WORKOUT {
        string userId PK "PartitionKey"
        string rowKey PK "inverted start ticks"
        string workoutId
        string templateId
        string status "active | finished"
        datetime startedAtUtc
        datetime endedAtUtc
        int currentExercise
        int currentSet
        json exercises "snapshot: id, name, sets, reps range, rest"
    }
    SET_LOG {
        string partitionKey PK "userId|workoutId"
        string rowKey PK "EE-SS position"
        string exerciseId "stable identity"
        int exercise "position in workout"
        int set
        int reps
        double weightKg
        datetime loggedAtUtc
    }
```
`EXERCISE`, `DAY` and `DAY_EXERCISE` live in the embedded plan JSON (read-only); `WORKOUT` and `SET_LOG` are the Table Storage tables.

### Purging all data
After deploying a storage-format change (or to start fresh): `./scripts/purge-data.sh` (reads the account from `azd env get-value STORAGE_ACCOUNT_NAME`,
needs the *Storage Table Data Contributor* role, asks you to type the account name, deletes and recreates both tables). Irreversible.

## Analysis views
- **Workouts (per day):** each exercise of a day with the plan's rep range, this session's sets (coloured below / in / top of range), the previous session, a % change of the best set and a trend sparkline.
- **Exercises:** every set as a dot per session (number = reps, colour = set number, ring = best set), rep records with the set they were reached in ("set 7 of 8"), and which set the session best usually comes in.
- "Best" uses the estimated 1RM `weight × (1 + reps/30)` (reps capped at 12), so 3×95 kg ranks above 1×100 kg. Exercises without added weight are compared by reps.
