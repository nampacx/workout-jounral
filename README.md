# 🏋️ Workout Journal

A simple, personal workout tracker that I built to scratch two itches:

1. 🎯 Find out how well [FreeHand](https://microsoft.github.io/FreeHand/) works for my day-to-day development.
2. 📝 Create an inexpensive workout journal that has exactly the planning, logging, and analysis features I need.

This repository is therefore both a **working workout app** and a **FreeHand experimentation repository**. Some features, fixes, and documentation are intentionally handled through FreeHand so I can see where agent-assisted development helps and where it still needs human review.

The third goal is to keep the deployment deliberately approachable: the project should be cheap to run, and the steps should be simple enough for someone else to deploy their own copy.

## What you can do

- Plan a reusable workout split and edit tagged exercises in a desktop-friendly management workspace.
- Log reps and weights from a phone or desktop.
- Install the app on Android or desktop and start, log, and finish workouts without a connection; reconnect to synchronize saved changes.
- Resume active sessions or close workouts you forgot to finish.
- Review workout history, estimated 1RM trends, rep ranges, records, and progress between sessions.
- Generate an optional, clearly marked demo plan with sample history, then remove only that demo data later.
- Keep each user's data private behind Microsoft Entra sign-in and an `athlete` role.

To prepare the PWA for offline use, sign in once while online and let the latest plan and history load. Plan management, deletion, and demo-data changes remain online-only. An offline workout is stored on that browser/device until it reconnects and the queue finishes synchronizing.

On Android Chrome, open the app, choose **Install app** (or **Add to Home screen**), and launch it from the installed icon. A later sign-in may still be required if the Entra session expires.

## 🧱 How it works

```text
Browser ─► Azure Static Web Apps (Standard)
              └─ /api/* ─► Azure Functions (.NET 11, isolated worker)
                              └─ Azure Table Storage
```

The React/Vite web app, .NET API, infrastructure, and deployment automation all live in this repository. The app is deployed with Azure Developer CLI (`azd`).

## 🚀 Deploy your own

Prerequisites: `azd`, `az`, Node 26 LTS, the .NET 11 SDK, and permission to create Microsoft Entra app registrations. On Windows, also install PowerShell 7 and Git for Windows.

```bash
az login
azd auth login
azd env new workout-journal
azd env set AZURE_LOCATION westeurope
azd env set BUDGET_CONTACT_EMAIL you@example.com
azd env set ALLOWED_USER_EMAIL you@your-tenant.com
azd up
```

At the end of provisioning, open the printed one-time invitation link while signed in as the allowed user. Then open the web app URL:

```bash
azd env get-value WEB_URI
```

See **[Deploy to Azure](docs/deployment.md)** for prerequisites, what `azd up` creates, invitation details, pipeline setup, and troubleshooting.

> [!NOTE]
> The Static Web Apps Standard plan is the main cost, at approximately USD 9/month. The Functions, storage, and monitoring resources are designed to stay in or near their Azure free grants. See the [cost overview](docs/operations.md#-costs).

## 📚 Documentation

- **[Development](docs/development.md)** — run the web app, API, and Azurite locally; run tests.
- **[Deploy to Azure](docs/deployment.md)** — manual deployment and GitHub Actions setup.
- **[Architecture and data model](docs/architecture.md)** — components, security boundaries, data ownership, and entities.
- **[Operations and monitoring](docs/operations.md)** — costs, OpenTelemetry, CI, data maintenance, and health checks.
- **[API reference](docs/api.md)** — authenticated endpoints and workout behavior.
- **[Analysis behavior](docs/analysis.md)** — how trends, comparisons, and estimated 1RM are calculated.
- **[FreeHand experiment](.github/FREEHAND.md)** — how this repository uses FreeHand as an issue assistant, including setup and security considerations.
- **[Contributing](.github/CONTRIBUTING.md)**, **[security policy](.github/SECURITY.md)**, and **[Code of Conduct](.github/CODE_OF_CONDUCT.md)** — repository participation and private vulnerability reporting.
- **[License](LICENSE)** and **[third-party notices](THIRD_PARTY_NOTICES.md)** — project and dependency terms.

## 🧪 Experimenting with FreeHand

The `.github/workflows/freehand.yml` workflow can turn a trusted, authorized issue or comment into a **draft pull request**. It is not an auto-merge system: generated code, documentation, and tests still need human review.

To learn about FreeHand itself, visit the [FreeHand project site](https://microsoft.github.io/FreeHand/). To set up this repository's workflow, follow the [FreeHand guide](.github/FREEHAND.md).

## 📖 Repository guidance

See [AGENTS.md](AGENTS.md) for repository-specific engineering and validation instructions.
