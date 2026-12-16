#!/usr/bin/env bash
# Stand up production from nothing (docs/runbooks/provision-production.md,
# steps 1-10). Safe to re-run: anything that already exists is kept as is.
#
#   .github/scripts/provision-production.sh
#
# Override any name by setting it first, e.g. LOC=eastus .github/scripts/...
# PUBLIC_ORIGIN=https://<custom-domain> replaces the app's AUTH_URL; without
# it, an existing AUTH_URL is kept and a new app gets its Azure address.
# Needs: az (signed in), gh (signed in, repo admin), node. Run from the repo
# root in Git Bash, macOS or Linux. Secrets are read without echoing and are
# never written to disk.
set -euo pipefail

# Git Bash rewrites arguments that look like paths (/subscriptions/...) into
# Windows paths, which breaks every Azure resource id. Turn that off.
export MSYS_NO_PATHCONV=1

RG=${RG:-rg-safewatch}
LOC=${LOC:-canadacentral}
ENV=${ENV:-cae-safewatch}
APP=${APP:-safewatch}
JOB="$APP-migrate"
WORKER_JOB="$APP-worker"
SP_NAME=${SP_NAME:-gh-$APP-deploy}

step() { printf '\n==> %s\n' "$*"; }
exists() { "$@" -o none >/dev/null 2>&1; }

step "Checking tools and sign-ins"
for tool in az gh node; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool"; exit 1; }
done
az account show -o none || { echo "Run: az login"; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Run: gh auth login"; exit 1; }
REPO=$(gh repo view --json nameWithOwner -q .nameWithOwner)
SUB_ID=$(az account show --query id -o tsv)
TENANT_ID=$(az account show --query tenantId -o tsv)
echo "Subscription: $(az account show --query name -o tsv) ($SUB_ID)"
echo "Repo: $REPO   RG=$RG  LOC=$LOC  ENV=$ENV  APP=$APP"
read -r -p "Continue? [y/N] " ok
[ "$ok" = y ] || [ "$ok" = Y ] || exit 1

step "1. CLI extension and resource providers"
az extension add --name containerapp --upgrade --only-show-errors
for ns in Microsoft.App Microsoft.OperationalInsights; do
  az provider register --namespace "$ns" --wait -o none
done

step "3. Resource group and Container Apps environment"
az group create -n "$RG" -l "$LOC" -o none
if exists az containerapp env show -n "$ENV" -g "$RG"; then
  mode=$(az containerapp env show -n "$ENV" -g "$RG" --query properties.environmentMode -o tsv 2>/dev/null || true)
  if [ "$mode" = Express ]; then
    echo "Environment $ENV is an Express environment, which can't run the migrate job."
    echo "Delete the app and the environment, then re-run this script:"
    echo "  az containerapp delete -n $APP -g $RG --yes"
    echo "  az containerapp env delete -n $ENV -g $RG --yes"
    exit 1
  fi
  echo "Environment $ENV exists; keeping it."
else
  # Preview builds of the containerapp extension default to Express mode,
  # which has no Jobs. Ask for the regular mode when the flag exists.
  mode_args=()
  if az containerapp env create -h 2>/dev/null | grep -q -- --environment-mode; then
    mode_args=(--environment-mode WorkloadProfiles)
  fi
  az containerapp env create -n "$ENV" -g "$RG" -l "$LOC" "${mode_args[@]}" -o none
fi

step "4. Identity GitHub Actions signs in as (OIDC, no password)"
CLIENT_ID=$(az ad app list --display-name "$SP_NAME" --query "[0].appId" -o tsv)
if [ -z "$CLIENT_ID" ]; then
  CLIENT_ID=$(az ad app create --display-name "$SP_NAME" --query appId -o tsv)
fi
exists az ad sp show --id "$CLIENT_ID" || az ad sp create --id "$CLIENT_ID" -o none
RG_ID=$(az group show -n "$RG" --query id -o tsv)
if [ -z "$(az role assignment list --assignee "$CLIENT_ID" --scope "$RG_ID" --role Contributor --query "[0].id" -o tsv)" ]; then
  # A new service principal takes a moment to be visible to role assignment.
  for attempt in 1 2 3 4 5 6; do
    az role assignment create --assignee "$CLIENT_ID" --role Contributor --scope "$RG_ID" -o none && break
    [ "$attempt" = 6 ] && exit 1
    echo "Waiting for the identity to propagate..."; sleep 10
  done
fi
SUBJECT="repo:$REPO:ref:refs/heads/main"
if [ -z "$(az ad app federated-credential list --id "$CLIENT_ID" --query "[?subject=='$SUBJECT'].name" -o tsv)" ]; then
  az ad app federated-credential create --id "$CLIENT_ID" -o none --parameters "{
    \"name\": \"deploy-from-main\",
    \"issuer\": \"https://token.actions.githubusercontent.com\",
    \"subject\": \"$SUBJECT\",
    \"audiences\": [\"api://AzureADTokenExchange\"]}"
fi

step "5. Repo variables the workflow reads (none are secrets)"
gh variable set AZURE_CLIENT_ID --body "$CLIENT_ID"
gh variable set AZURE_TENANT_ID --body "$TENANT_ID"
gh variable set AZURE_SUBSCRIPTION_ID --body "$SUB_ID"
gh variable set AZURE_RESOURCE_GROUP --body "$RG"
gh variable set AZURE_CONTAINERAPP --body "$APP"

APP_EXISTS=no; exists az containerapp show -n "$APP" -g "$RG" && APP_EXISTS=yes
JOB_EXISTS=no; exists az containerapp job show -n "$JOB" -g "$RG" && JOB_EXISTS=yes

if [ "$APP_EXISTS" = no ] || [ "$JOB_EXISTS" = no ]; then
  step "6. Secrets (typing is hidden; paste and press Enter)"
  read -r -s -p "DATABASE_URL (ends in ?sslmode=require): " DATABASE_URL; echo
  [ -n "$DATABASE_URL" ] || { echo "DATABASE_URL is required."; exit 1; }
  if [ "$APP_EXISTS" != "$JOB_EXISTS" ]; then
    resource=(containerapp)
    existing_name=$APP
    if [ "$JOB_EXISTS" = yes ]; then
      resource=(containerapp job)
      existing_name=$JOB
    fi
    existing_url=$(az "${resource[@]}" secret list -n "$existing_name" -g "$RG" \
      --show-values --query "[?name=='database-url'].value | [0]" -o tsv)
    if [ -z "$existing_url" ] || [ "$DATABASE_URL" != "$existing_url" ]; then
      echo "DATABASE_URL does not match $existing_name's database-url secret. Reconcile the database URLs before continuing."
      exit 1
    fi
    unset existing_url
  fi
fi

if [ "$APP_EXISTS" = no ]; then
  read -r -s -p "UPSTASH_REDIS_REST_URL (production database): " UPSTASH_URL; echo
  read -r -s -p "UPSTASH_REDIS_REST_TOKEN: " UPSTASH_TOKEN; echo
  [ -n "$UPSTASH_URL" ] || { echo "UPSTASH_REDIS_REST_URL is required."; exit 1; }
  [ -n "$UPSTASH_TOKEN" ] || { echo "UPSTASH_REDIS_REST_TOKEN is required."; exit 1; }
  AUTH_SECRET=$(node -e "process.stdout.write(require('crypto').randomBytes(33).toString('base64'))")

  step "7. Container App (placeholder image; the first deploy replaces it)"
  az containerapp create -n "$APP" -g "$RG" --environment "$ENV" -o none \
    --image mcr.microsoft.com/k8se/quickstart:latest \
    --ingress external --target-port 3000 \
    --min-replicas 1 --max-replicas 1 --revisions-mode single \
    --secrets database-url="$DATABASE_URL" auth-secret="$AUTH_SECRET" \
      github-id=unset github-secret=unset \
      upstash-url="$UPSTASH_URL" upstash-token="$UPSTASH_TOKEN" \
    --env-vars DATABASE_URL=secretref:database-url AUTH_SECRET=secretref:auth-secret \
      GITHUB_ID=secretref:github-id GITHUB_SECRET=secretref:github-secret \
      UPSTASH_REDIS_REST_URL=secretref:upstash-url \
      UPSTASH_REDIS_REST_TOKEN=secretref:upstash-token \
      AUTH_TRUST_HOST=true PG_POOL_MAX=1 LOG_LEVEL=info
else
  echo "Container App $APP exists; keeping its secrets and settings."
fi

step "8. Readiness and liveness probes on /api/health (ADR-0013), and the app's own address (ADR-0025)"
az containerapp revision set-mode -n "$APP" -g "$RG" --mode single -o none
APP_ID=$(az containerapp show -n "$APP" -g "$RG" --query id -o tsv)
# Custom writes compare Origin against AUTH_URL; unset, every one is refused.
# An existing value may name a custom domain the ingress FQDN knows nothing
# about, so it is kept unless PUBLIC_ORIGIN says otherwise.
CURRENT_AUTH_URL=$(az containerapp show -n "$APP" -g "$RG" \
  --query "properties.template.containers[0].env[?name=='AUTH_URL'].value | [0]" -o tsv)
if [ -n "${PUBLIC_ORIGIN:-}" ]; then
  # Parsed as the app parses it (apps/web/app/api/origin.ts): a value it can't
  # read would refuse every write. A path would also move Auth.js's routes.
  AUTH_URL=$(node -e '
    try {
      const u = new URL(process.argv[1]);
      if (u.protocol === "https:" && u.hostname && !u.username && !u.password &&
          u.pathname === "/" && !u.search && !u.hash) process.stdout.write(u.origin);
    } catch {}' "$PUBLIC_ORIGIN")
  [ -n "$AUTH_URL" ] || { echo "PUBLIC_ORIGIN must be an https:// origin with no path or credentials, e.g. https://safewatch.example"; exit 1; }
elif [ -n "$CURRENT_AUTH_URL" ]; then
  AUTH_URL=$CURRENT_AUTH_URL
else
  FQDN=$(az containerapp show -n "$APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
  [ -n "$FQDN" ] || { echo "$APP has no external ingress address; re-run with PUBLIC_ORIGIN=https://<address>."; exit 1; }
  AUTH_URL="https://$FQDN"
fi
if [ "$AUTH_URL" != "$CURRENT_AUTH_URL" ]; then
  az containerapp update -n "$APP" -g "$RG" --set-env-vars AUTH_URL="$AUTH_URL" -o none
fi
echo "AUTH_URL: $AUTH_URL"
CONTAINERS=$(az containerapp show -n "$APP" -g "$RG" --query properties.template.containers -o json \
  | node -e '
    let s = ""; process.stdin.on("data", d => s += d).on("end", () => {
      const c = JSON.parse(s);
      // Newer CLI versions read fields (imageType) that this api-version
      // rejects on write. Drop them; they are read-only labels.
      delete c[0].imageType;
      c[0].probes = [
        { type: "Readiness", httpGet: { path: "/api/health", port: 3000 },
          periodSeconds: 10, timeoutSeconds: 5, failureThreshold: 3 },
        { type: "Liveness", httpGet: { path: "/api/health", port: 3000 },
          initialDelaySeconds: 60, periodSeconds: 30, timeoutSeconds: 5, failureThreshold: 3 },
      ];
      process.stdout.write(JSON.stringify(c));
    });')
az rest --method patch -o none \
  --url "https://management.azure.com$APP_ID?api-version=2024-03-01" \
  --body "{\"properties\":{\"template\":{\"containers\":$CONTAINERS}}}"
echo "Probes: $(az containerapp show -n "$APP" -g "$RG" --query "properties.template.containers[0].probes[].type" -o tsv | tr '\n' ' ')"

step "9. Migrate job (ADR-0014)"
if [ "$JOB_EXISTS" = no ]; then
  az containerapp job create -n "$JOB" -g "$RG" --environment "$ENV" -o none \
    --trigger-type Manual --replica-timeout 1800 --replica-retry-limit 0 \
    --parallelism 1 --replica-completion-count 1 --cpu 0.5 --memory 1Gi \
    --image mcr.microsoft.com/k8se/quickstart-jobs:latest \
    --command "/app/apps/migrate/node_modules/.bin/tsx" \
    --args "/app/apps/migrate/src/index.ts" \
    --secrets database-url="$DATABASE_URL" \
    --env-vars DATABASE_URL=secretref:database-url
else
  echo "Job $JOB exists; keeping it."
fi

step "10. Worker job (ADR-0018)"
if exists az containerapp job show -n "$WORKER_JOB" -g "$RG"; then
  echo "Job $WORKER_JOB exists; keeping it."
else
  # Read the app's own secrets instead of asking again: the worker has to
  # reach the same database and the same Redis as the app, and a second
  # prompt is a second chance to typo one of them.
  secret_of() {
    az containerapp secret list -n "$APP" -g "$RG" --show-values \
      --query "[?name=='$1'].value | [0]" -o tsv
  }
  WORKER_DB=$(secret_of database-url)
  WORKER_UPSTASH_URL=$(secret_of upstash-url)
  WORKER_UPSTASH_TOKEN=$(secret_of upstash-token)
  for value in "$WORKER_DB" "$WORKER_UPSTASH_URL" "$WORKER_UPSTASH_TOKEN"; do
    [ -n "$value" ] || { echo "Couldn't read the app's secrets; create the app first."; exit 1; }
  done
  # Placeholder image, as with the migrate job: the deploy points it at the
  # real one, and the command only exists inside that image.
  az containerapp job create -n "$WORKER_JOB" -g "$RG" --environment "$ENV" -o none \
    --trigger-type Schedule --cron-expression "*/5 * * * *" \
    --replica-timeout 600 --replica-retry-limit 0 \
    --parallelism 1 --replica-completion-count 1 --cpu 0.5 --memory 1Gi \
    --image mcr.microsoft.com/k8se/quickstart-jobs:latest \
    --command "/app/apps/worker/node_modules/.bin/tsx" \
    --args "/app/apps/worker/src/once.ts" \
    --secrets database-url="$WORKER_DB" upstash-url="$WORKER_UPSTASH_URL" \
      upstash-token="$WORKER_UPSTASH_TOKEN" \
    --env-vars DATABASE_URL=secretref:database-url \
      UPSTASH_REDIS_REST_URL=secretref:upstash-url \
      UPSTASH_REDIS_REST_TOKEN=secretref:upstash-token \
      PG_POOL_MAX=1 LOG_LEVEL=info
  unset WORKER_DB WORKER_UPSTASH_URL WORKER_UPSTASH_TOKEN
  echo "Real AI briefs and push delivery need SUMMARY_* and WEB_PUSH_* on this job; see the runbook."
fi

FQDN=$(az containerapp show -n "$APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
cat <<EOF

Done. Production is provisioned; nothing is deployed yet.
Public address: https://$FQDN

Next (docs/runbooks/provision-production.md, step 11 onward):
  - Merge the deploy workflow to main, then: gh workflow run deploy.yml --ref main
  - Make the GHCR package public, re-run the deploy, check https://$FQDN/api/health
  - Production GitHub OAuth app with callback https://$FQDN/api/auth/callback/github
EOF
