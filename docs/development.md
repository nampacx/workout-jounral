# 💻 Local development

## Prerequisites

- Node 26 LTS and npm
- .NET 11 SDK
- Azure Functions Core Tools v4
- Azurite, available through `npx`

## Run the app

Use a separate terminal for each process.

### 1. Start table storage

```bash
npx azurite-table --silent
```

### 2. Start the API

```bash
cd api/WorkoutJournal.Api
cp -n local.settings.sample.json local.settings.json
func start
```

`local.settings.json` is ignored by Git and may hold local-only settings.

### 3. Start the web app

```bash
cd web
npm ci
npm run dev
```

To run the web app through the Static Web Apps CLI and emulate authentication:

```bash
cd web
npx @azure/static-web-apps-cli start http://localhost:5173 \
  --api-location http://localhost:7071
```

In the SWA CLI login form, create a user with the `athlete` role.

## Build and test

Restore API packages before running the .NET tests:

```bash
dotnet restore api/WorkoutJournal.Api/WorkoutJournal.Api.csproj
cd api
dotnet test --configuration Release
```

Run the web tests from `web`:

```bash
npm test
```

The API integration tests use Azurite on port `10002` when it is running. CI starts the emulator explicitly.

A local web production build needs the no-tenant development switch because provisioning normally supplies `AZURE_TENANT_ID`:

```bash
cd web
SWA_ALLOW_NO_TENANT=1 npm run build
```

## Local monitoring

Without an Azure Monitor connection string, the worker still starts and uses normal console logging. To send local OpenTelemetry data to a test resource, set `APPLICATIONINSIGHTS_CONNECTION_STRING` in the ignored `local.settings.json` file. Never commit a connection string.
