# Contributing

Thank you for considering a contribution.

## Before starting

- Search existing issues before opening a duplicate.
- Use an issue or discussion to agree on substantial design changes.
- Keep changes focused and avoid committing generated build output, local settings, credentials, or `.azure` state.

## Development

Prerequisites and architecture are documented in [README.md](../README.md). For local setup:

```bash
# Web
cd web
npm ci
npm test
SWA_ALLOW_NO_TENANT=1 npm run build

# API
cd api
# Start Azurite on port 10002, then:
dotnet restore WorkoutJournal.Api/WorkoutJournal.Api.csproj
dotnet test --configuration Release
```

Set `REQUIRE_AZURITE=1` for API integration tests. Install the .NET SDK version required by the API project.

## Pull requests

- Target `main` and keep the pull request small.
- Add or update tests for changed behavior.
- Run relevant checks before requesting review.
- Do not include secrets, personal data, infrastructure identifiers, or deployment output.
- Use clear commit messages and describe user-visible behavior and migration implications.

CI and CodeQL report their results on pull requests, but they are not mandatory merge gates while the project has a single maintainer. Review their results before merging. Reviews are welcome but are not mandatory. By contributing, you agree that your contribution is provided under the repository's MIT License.
