#!/bin/sh
# azd postprovision hook: idempotently wires Entra sign-in into the Static Web App.
#  1. single-tenant app registration (redirect URI = SWA callback)
#  2. client secret -> SWA app setting (created once; re-runs never rotate it)
#  3. optional invitation granting role "athlete" to ALLOWED_USER_EMAIL
# Requires: az CLI logged in (az login) with rights to create app registrations.
set -eu

# CI (GitHub Actions deploy) must not touch Entra: the app registration is created once by a local `azd up`.
if [ "${SKIP_ENTRA_SETUP:-}" = "true" ]; then
  echo "SKIP_ENTRA_SETUP=true - skipping Entra / SWA auth setup"
  exit 0
fi

: "${AZURE_ENV_NAME:?}" "${AZURE_RESOURCE_GROUP:?}" "${WEB_NAME:?}" "${WEB_URI:?}"
HOST="${WEB_URI#https://}"
REDIRECT="${WEB_URI}/.auth/login/aad/callback"

command -v az >/dev/null 2>&1 || { echo "az CLI is required for the postprovision hook" >&2; exit 1; }

APP_ID="$(azd env get-value AAD_CLIENT_ID 2>/dev/null || true)"
case "$APP_ID" in *ERROR*|*"not found"*) APP_ID="" ;; esac

if [ -z "$APP_ID" ]; then
  echo "Creating Entra app registration workout-journal-$AZURE_ENV_NAME"
  APP_ID="$(az ad app create --display-name "workout-journal-$AZURE_ENV_NAME" \
    --sign-in-audience AzureADMyOrg \
    --web-redirect-uris "$REDIRECT" \
    --enable-id-token-issuance true \
    --query appId -o tsv)"
  azd env set AAD_CLIENT_ID "$APP_ID"
else
  az ad app update --id "$APP_ID" --web-redirect-uris "$REDIRECT" --enable-id-token-issuance true
fi

# Create the secret only if the SWA does not have one yet.
HAS_SECRET="$(az staticwebapp appsettings list -n "$WEB_NAME" -g "$AZURE_RESOURCE_GROUP" \
  --query "properties.AAD_CLIENT_SECRET" -o tsv 2>/dev/null || true)"
if [ -z "$HAS_SECRET" ]; then
  echo "Creating client secret (valid 2 years) and storing it as SWA app setting"
  SECRET="$(az ad app credential reset --id "$APP_ID" --append --years 2 --display-name "swa-$AZURE_ENV_NAME" --query password -o tsv)"
  az staticwebapp appsettings set -n "$WEB_NAME" -g "$AZURE_RESOURCE_GROUP" \
    --setting-names "AAD_CLIENT_ID=$APP_ID" "AAD_CLIENT_SECRET=$SECRET" >/dev/null
  unset SECRET
else
  az staticwebapp appsettings set -n "$WEB_NAME" -g "$AZURE_RESOURCE_GROUP" \
    --setting-names "AAD_CLIENT_ID=$APP_ID" >/dev/null
fi

ALLOWED="$(azd env get-value ALLOWED_USER_EMAIL 2>/dev/null || true)"
case "$ALLOWED" in *ERROR*|*"not found"*) ALLOWED="" ;; esac
if [ -n "$ALLOWED" ]; then
  echo "Creating invitation for $ALLOWED (role: athlete) – open the link below once, signed in as that user:"
  az staticwebapp users invite -n "$WEB_NAME" -g "$AZURE_RESOURCE_GROUP" \
    --authentication-provider AAD --domain "$HOST" --user-details "$ALLOWED" \
    --roles athlete --invitation-expiration-in-hours 24 --query invitationUrl -o tsv
else
  echo "No ALLOWED_USER_EMAIL set. Invite yourself with: azd env set ALLOWED_USER_EMAIL you@tenant.com && azd provision"
fi
