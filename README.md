# Workout Journal

Personal workout logger (Trainingsplan v14, 5-day split). React + Vite SPA on **Azure Static Web Apps**,
**.NET 8 isolated Azure Functions** API, **Azure Table Storage**. Deployed with `azd`.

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
Prerequisites: `azd`, `az` (logged in: `az login`), Node 20+, .NET 8 SDK, on Windows also PowerShell 7 and Git for Windows, permission to create app registrations.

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
# 2. API (needs Azure Functions Core Tools v4)
cd api/WorkoutJournal.Api && func start
# 3. web (+ SWA CLI emulates auth; create a user with role "athlete" in its login form)
cd web && npm ci && npm run dev          # or: npx @azure/static-web-apps-cli start http://localhost:5173 --api-location http://localhost:7071
```
Tests: `cd api && dotnet test` (integration test uses Azurite on port 10002 if running) and `cd web && npm test`.
Local web builds need `SWA_ALLOW_NO_TENANT=1 npm run build` (on deploy it comes from the provisioning output).

## API (all require role `athlete`)
`GET /api/templates` · `GET /api/workouts/active` · `POST /api/workouts {templateId}` ·
`PUT /api/workouts/{id}/sets/{exercise}/{set} {reps, weightKg}` · `PATCH /api/workouts/{id} {currentExercise,currentSet}` ·
`POST /api/workouts/{id}/finish` (end = now) · `POST /api/workouts/{id}/close` (forgotten workout: end = last logged set).
`GET /api/history` returns all finished workouts with their sets (exercise names resolved from the plan) for the analysis views.
Start/end timestamps are always set server-side (UTC). Sets beyond the plan are allowed (up to 12 per exercise) for ramps / 1RM tests.

## Analysis views
- **Workouts (per day):** each exercise of a day with the plan's rep range, this session's sets (coloured below / in / top of range), the previous session, a % change of the best set and a trend sparkline.
- **Exercises:** every set as a dot per session (number = reps, colour = set number, ring = best set), rep records with the set they were reached in ("set 7 of 8"), and which set the session best usually comes in.
- "Best" uses the estimated 1RM `weight × (1 + reps/30)` (reps capped at 12), so 3×95 kg ranks above 1×100 kg. Exercises without added weight are compared by reps.
