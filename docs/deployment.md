# 🚀 Deploy to Azure

The default path uses Azure Developer CLI (`azd`) and creates a low-cost, single-tenant deployment for one or a small number of trusted users.

## Prerequisites

- Azure CLI (`az`) with an account that can create and assign resources
- Azure Developer CLI (`azd`)
- Permission to create Microsoft Entra app registrations
- Node 26 LTS and npm
- .NET 11 SDK
- On Windows: PowerShell 7 and Git for Windows

You can verify the Azure login before continuing:

```bash
az login
azd auth login
```

## First deployment

```bash
azd env new workout-journal
azd env set AZURE_LOCATION westeurope
azd env set BUDGET_CONTACT_EMAIL you@example.com
azd env set ALLOWED_USER_EMAIL you@your-tenant.com
azd up
```

`ALLOWED_USER_EMAIL` must identify a member or guest in your Microsoft Entra tenant. Personal Microsoft accounts such as `@outlook.com` addresses can only sign in after they have been invited as guests.

`azd up` performs three main tasks:

1. Provisions the Azure resources.
2. Runs `hooks/postprovision.sh` to create the Entra app registration, store its client secret in Static Web Apps, and print a one-time invitation link.
3. Deploys the API and web application.

Open the invitation link **once**, while signed in as the allowed user. This assigns the Static Web Apps `athlete` role. Afterwards, open the application URL:

```bash
azd env get-value WEB_URI
```

On the home screen, desktop users can scan the QR code to open the app on a phone. The phone must be able to reach the displayed host and sign in with an authorized account. A `localhost` address points to the phone itself, not the development computer.

## What is provisioned

- Azure Static Web Apps Standard
- Azure Functions Flex Consumption plan
- .NET 11 isolated Functions application
- Azure Table Storage
- Application Insights and Log Analytics
- A resource-group budget alert
- Managed identities and least-privilege role assignments

## Entra client secret rotation

The generated Entra client secret is valid for two years. Rotate it and update the Static Web Apps setting `AAD_CLIENT_SECRET` before it expires:

```bash
az ad app credential reset --id <application-client-id>
```

Store the new value only in the Azure setting—never in Git.

## Region compatibility

If Flex Consumption cannot be linked as a Static Web Apps backend in the selected region, switch `infra/modules/functionapp.bicep` to a Y1 Linux Consumption plan.

## GitHub Actions deployment

`.github/workflows/deploy.yml` deploys on every push to `main` or when started manually. The flow is:

`CI` → approval of the `production` environment → `azd provision` → `azd deploy`

GitHub authentication uses a federated identity (OIDC), so the repository does not need an Azure client secret.

### One-time pipeline setup

1. Install `gh`, sign in with `gh auth login`, and initialize an `azd` environment as described above. Your account needs resource, role-assignment, and Entra app-registration permissions at the required scopes.
2. Run:

   ```bash
   azd pipeline config --provider github --auth-type federated
   ```

   This creates or reuses an Azure deployment identity and sets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_ENV_NAME`, and `AZURE_LOCATION` as repository variables.

   The command may also generate `.github/workflows/azure-dev.yml`. Remove that duplicate workflow so that only `deploy.yml` deploys the project. Confirm that the deployment identity has **Contributor** and **User Access Administrator** at subscription scope.
3. Set the GitHub repository variable `BUDGET_CONTACT_EMAIL`; optionally set `MONTHLY_BUDGET_EUR`.
4. Configure the GitHub `production` environment with a required reviewer and restrict deployments to `main`. Verify the reviewer after changing repository ownership or plan. This repository currently requires approval by the maintainer.
5. Add a federated credential for the `production` environment to the deployment identity. The subject must match the repository's actual OIDC subject format. Inspect it with:

   ```bash
   gh api repos/<owner>/<repo>/actions/oidc/customization/sub
   ```

   For an `azd`-created user-assigned managed identity:

   ```bash
   az identity federated-credential create \
     --resource-group <identity-resource-group> \
     --identity-name <identity-name> \
     --name gh-production \
     --issuer https://token.actions.githubusercontent.com \
     --subject '<exact-production-environment-subject>' \
     --audiences api://AzureADTokenExchange
   ```

   For an app registration, use `az ad app federated-credential create` instead. An `azd`-configured branch credential does not match an environment-scoped deployment job.
6. Run the **Deploy** workflow.

The first pipeline deployment provisions and deploys, but it skips the Entra sign-in hook. Complete that setup once locally with the same `azd` environment:

```bash
azd env refresh
./hooks/postprovision.sh
```

Open the printed invitation link as the allowed user. The deployment identity itself does not need Entra app-registration privileges. On Windows, run the hook in Git Bash with `az` and `azd` on `PATH`.
