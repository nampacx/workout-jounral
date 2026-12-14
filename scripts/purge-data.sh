#!/usr/bin/env bash
# Deletes ALL workout data (tables Workouts + SetLogs) of the deployed azd environment and recreates the empty tables.
# Needs: az (logged in, role "Storage Table Data Contributor" on the account), azd. Irreversible.
set -euo pipefail

ACCOUNT="${1:-$(azd env get-value STORAGE_ACCOUNT_NAME 2>/dev/null || true)}"
if [ -z "$ACCOUNT" ]; then
  echo "Usage: $0 <storage-account-name>   (or set STORAGE_ACCOUNT_NAME in the azd env)" >&2; exit 1
fi

echo "This permanently deletes ALL data in tables Workouts and SetLogs of storage account '$ACCOUNT'."
read -r -p "Type the account name to confirm: " answer
[ "$answer" = "$ACCOUNT" ] || { echo "Aborted."; exit 1; }

for t in Workouts SetLogs; do
  az storage table delete --name "$t" --account-name "$ACCOUNT" --auth-mode login >/dev/null || true
done
# A deleted table name is unavailable for a short while; retry creating.
for t in Workouts SetLogs; do
  for i in $(seq 1 12); do
    if az storage table create --name "$t" --account-name "$ACCOUNT" --auth-mode login >/dev/null 2>&1; then
      echo "Recreated $t"; break
    fi
    [ "$i" = 12 ] && { echo "Could not recreate $t - run 'azd provision' to restore it." >&2; exit 1; }
    sleep 10
  done
done
echo "Done."
