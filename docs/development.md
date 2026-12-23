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

The web suite uses an in-memory IndexedDB implementation to verify durable offline workout snapshots and ordered start/set/finish replay.

The API integration tests use Azurite on port `10002` when it is running. CI starts the emulator explicitly.

A local web production build needs the no-tenant development switch because provisioning normally supplies `AZURE_TENANT_ID`:

```bash
cd web
SWA_ALLOW_NO_TENANT=1 npm run build
```

The production build generates the PWA manifest and service worker. Open the built app through Static Web Apps rather than `file://` when testing installation, because manifests and service workers require HTTPS or localhost.

### Manual Android PWA check

1. Sign in online in Chrome and wait for the home screen, plan, and history to load.
2. Install the app from **Install app** or **Add to Home screen**.
3. Launch it from the installed icon, enable airplane mode, and start, log, finish, close, and reopen a workout.
4. Reconnect and confirm the workout appears once in history and the unsynced-change banner clears.

An expired Entra session blocks synchronization until the user signs in again; the pending local workout must remain available on the device.

## Local monitoring

Without an Azure Monitor connection string, the worker still starts and uses normal console logging. To send local OpenTelemetry data to a test resource, set `APPLICATIONINSIGHTS_CONNECTION_STRING` in the ignored `local.settings.json` file. Never commit a connection string.
