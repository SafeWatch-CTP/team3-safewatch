<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:80bfaf86f1eb60ad2a70c1c8ff03ef6118792e9ab72d29f57d8602d4721cbe5d -->

# Production doesn't exist yet

**Use when:** standing up production from nothing: the first deploy, or a
rebuild after the resource group is gone.
**Last drilled:** ⚠ never

## Before you start

- Azure CLI signed in (`az login`) on the subscription that pays, with
  permission to create app registrations (Entra ID) and assign roles.
- `jq` installed (manual steps only; the script uses `node`).
- Admin on the GitHub repo (repo variables, package visibility) and `gh`
  signed in.
- A `DATABASE_URL` for a Postgres server that admits Azure services (on the
  server's *Networking* page, "Allow public access from any Azure service"
  is checked), ending in `?sslmode=require`.
- The production Upstash database's REST URL and token.
- Blast radius: creates new resources only. Nothing existing changes.

## Steps

Set and export the resource names in your shell before running the script,
using these defaults or your chosen overrides, so later address lookups and
OAuth secret commands use the same resources:

```bash
export APP=safewatch
export RG=rg-safewatch
```

Steps 1–9 are automated. Run `.github/scripts/provision-production.sh`
from the repo root (Git Bash on Windows), answer its prompts, then
continue at step 10. It defaults to `LOC=canadacentral`; override any name
by setting it first (`LOC=eastus .github/scripts/provision-production.sh`).
Re-running it keeps whatever already exists. The manual steps below are
what it does, for when it fails partway.

1. Install the CLI pieces and register the providers:
   `az extension add --name containerapp --upgrade`
   `az provider register --namespace Microsoft.App`
   `az provider register --namespace Microsoft.OperationalInsights`
2. Pick the names (lowercase; these are examples):
   `RG=rg-safewatch; LOC=eastus; ENV=cae-safewatch; APP=safewatch`
3. Create the resource group and the Container Apps environment:
   `az group create -n "$RG" -l "$LOC"`
   `az containerapp env create -n "$ENV" -g "$RG" -l "$LOC" --environment-mode WorkloadProfiles`
   (Without `--environment-mode`, preview CLI builds create an Express
   environment, which can't run the migrate job in step 9.)
4. Reuse the existing `gh-safewatch-deploy` identity during recovery;
   create it only when none exists. It may manage this resource group only.
   If multiple identities match, stop and choose the intended existing
   identity. If replacing an identity, first revoke the original identity’s
   Contributor role assignment on this resource group and delete its
   `deploy-from-main` federated credential, then create the replacement.
   ```bash
   CLIENT_ID=$(az ad app list --display-name gh-safewatch-deploy --query "[0].appId" -o tsv)
   if [ -z "$CLIENT_ID" ]; then
     CLIENT_ID=$(az ad app create --display-name gh-safewatch-deploy --query appId -o tsv)
   fi
   az ad sp show --id "$CLIENT_ID" -o none || az ad sp create --id "$CLIENT_ID"
   # Reuse an existing Contributor assignment and deploy-from-main credential;
   # run their create commands below only when absent.
   az role assignment create --assignee "$CLIENT_ID" --role Contributor \
     --scope "$(az group show -n "$RG" --query id -o tsv)"
   az ad app federated-credential create --id "$CLIENT_ID" --parameters '{
     "name": "deploy-from-main",
     "issuer": "https://token.actions.githubusercontent.com",
     "subject": "repo:SafeWatch-CTP/team3-safewatch:ref:refs/heads/main",
     "audiences": ["api://AzureADTokenExchange"]}'
   ```
5. Give the workflow the names it reads (none of these are secrets):
   ```bash
   gh variable set AZURE_CLIENT_ID --body "$CLIENT_ID"
   gh variable set AZURE_TENANT_ID --body "$(az account show --query tenantId -o tsv)"
   gh variable set AZURE_SUBSCRIPTION_ID --body "$(az account show --query id -o tsv)"
   gh variable set AZURE_RESOURCE_GROUP --body "$RG"
   gh variable set AZURE_CONTAINERAPP --body "$APP"
   ```
6. Read the secrets into the shell without echoing them. The Upstash
   values come from the production database's *REST API* panel, not a
   developer's:
   `read -s DATABASE_URL; read -s UPSTASH_URL; read -s UPSTASH_TOKEN`
   `AUTH_SECRET=$(openssl rand -base64 33)`
   All three prompted values are required. On partial recovery, verify
   `DATABASE_URL` exactly matches the surviving app or job’s `database-url`
   secret before creating the missing resource; stop and reconcile a mismatch.
7. Create the app from Microsoft's placeholder image. The first deploy
   replaces it with ours.
   ```bash
   az containerapp create -n "$APP" -g "$RG" --environment "$ENV" \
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
       SAFETY_FACILITIES_OVERPASS_URL=https://overpass-api.de/api/interpreter \
       GEOCODER_PHOTON_URL=https://photon.komoot.io/api \
       AUTH_TRUST_HOST=true PG_POOL_MAX=1 LOG_LEVEL=info
   ```
8. Add the readiness and liveness probes, and name the app's own public
   address. From now on a new revision gets traffic only after
   `/api/health` answers 200 (ADR-0013). The `set-mode` line also converts
   an older app that still runs in multiple-revision mode. `AUTH_URL` is
   the origin every custom write is checked against: a request whose
   `Origin` differs is refused, and an unset `AUTH_URL` refuses them all
   (ADR-0025). The two `FQDN`/`AUTH_URL` lines below set it to the Azure
   address; skip them if `AUTH_URL` already names a custom domain. When a
   custom domain is put in front of the app, or that address changes, set
   `AUTH_URL` to its origin instead:
   `az containerapp update -n "$APP" -g "$RG" --set-env-vars AUTH_URL=https://<custom-domain>`.
   The script keeps an existing `AUTH_URL` when re-run; run it with
   `PUBLIC_ORIGIN=https://<custom-domain>` to replace it.
   ```bash
   az containerapp revision set-mode -n "$APP" -g "$RG" --mode single
   APP_ID=$(az containerapp show -n "$APP" -g "$RG" --query id -o tsv)
   FQDN=$(az containerapp show -n "$APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
   [ -n "$FQDN" ] && az containerapp update -n "$APP" -g "$RG" --set-env-vars AUTH_URL="https://$FQDN"
   CONTAINERS=$(az containerapp show -n "$APP" -g "$RG" \
     --query properties.template.containers -o json | jq 'del(.[0].imageType) | .[0].probes = [
       {"type":"Readiness","httpGet":{"path":"/api/health","port":3000},
        "periodSeconds":10,"timeoutSeconds":5,"failureThreshold":3},
       {"type":"Liveness","httpGet":{"path":"/api/health","port":3000},
        "initialDelaySeconds":60,"periodSeconds":30,"timeoutSeconds":5,"failureThreshold":3}]')
   az rest --method patch \
     --url "https://management.azure.com$APP_ID?api-version=2024-03-01" \
     --body "{\"properties\":{\"template\":{\"containers\":$CONTAINERS}}}"
   ```
   Check: `az containerapp show -n "$APP" -g "$RG" --query "properties.template.containers[0].probes[].type"`
   lists `Readiness` and `Liveness`.
9. Create the migrate job. The workflow points it at each new image and
   runs it before deploying (ADR-0014). Its name must be `$APP-migrate`.
   ```bash
   az containerapp job create -n "$APP-migrate" -g "$RG" --environment "$ENV" \
     --trigger-type Manual --replica-timeout 1800 --replica-retry-limit 0 \
     --parallelism 1 --replica-completion-count 1 --cpu 0.5 --memory 1Gi \
     --image mcr.microsoft.com/k8se/quickstart-jobs:latest \
     --command "/app/apps/migrate/node_modules/.bin/tsx" \
     --args "/app/apps/migrate/src/index.ts" \
     --secrets database-url="$DATABASE_URL" \
     --env-vars DATABASE_URL=secretref:database-url
   ```
10. Create the worker job. Nothing ingests city incidents without it
    (ADR-0018). Its name must be `$APP-worker`, and the deploy points it at
    each new image. Everything it needs comes from the app, so all three
    resources reach the same database and the same Redis, and pull the
    image the same way:
    - **Environment**: read from the app, so this step works after the
      script, where only `APP` and `RG` are exported.
    - **Image**: the one the app's latest ready revision runs, so the job
      never starts on code that isn't serving, and works from its first
      tick. On a first provision, before any deploy, the app runs no
      `ghcr.io` image yet and the job starts on a placeholder until step 13.
    - **Pull credentials**: copied only if the app has them. A public
      package needs none. A private one, which is where a first deploy
      leaves it until step 12, needs the same `ghcr.io` login as the app,
      or every execution fails to pull.

    In Git Bash on Windows, run `export MSYS_NO_PATHCONV=1` first. Otherwise
    Git Bash rewrites `/app/...` into a Windows path, and every execution
    fails to find `once.ts`.
    ```bash
    secret() { az containerapp secret list -n "$APP" -g "$RG" --show-values --query "[?name=='$1'].value | [0]" -o tsv; }
    ENV=$(az containerapp show -n "$APP" -g "$RG" --query properties.environmentId -o tsv | sed 's#.*/##')
    # The latest *ready* revision, not properties.template: that is the latest
    # created one, which may be a revision that never passed its probe.
    READY=$(az containerapp show -n "$APP" -g "$RG" --query properties.latestReadyRevisionName -o tsv)
    IMAGE=""
    [ -n "$READY" ] && IMAGE=$(az containerapp revision show -n "$APP" -g "$RG" --revision "$READY" --query "properties.template.containers[0].image" -o tsv)
    case "$IMAGE" in ghcr.io/*) ;; *) IMAGE=mcr.microsoft.com/k8se/quickstart-jobs:latest ;; esac
    REG=$(az containerapp show -n "$APP" -g "$RG" --query "properties.configuration.registries[?server=='ghcr.io'] | [0]" -o json)
    REG_ARGS=()
    if [ -n "$REG" ] && [ "$REG" != "null" ]; then
      REG_ARGS=(--registry-server ghcr.io
        --registry-username "$(echo "$REG" | jq -r .username)"
        --registry-password "$(secret "$(echo "$REG" | jq -r .passwordSecretRef)")")
    fi
    DB=$(secret database-url); RURL=$(secret upstash-url); RTOK=$(secret upstash-token)
    az containerapp job create -n "$APP-worker" -g "$RG" --environment "$ENV" \
      --trigger-type Schedule --cron-expression "*/5 * * * *" \
      --replica-timeout 600 --replica-retry-limit 0 \
      --parallelism 1 --replica-completion-count 1 --cpu 0.5 --memory 1Gi \
      --image "$IMAGE" "${REG_ARGS[@]}" \
      --command "/app/apps/worker/node_modules/.bin/tsx" \
      --args "/app/apps/worker/src/once.ts" \
      --secrets database-url="$DB" upstash-url="$RURL" upstash-token="$RTOK" \
      --env-vars DATABASE_URL=secretref:database-url \
        UPSTASH_REDIS_REST_URL=secretref:upstash-url \
        UPSTASH_REDIS_REST_TOKEN=secretref:upstash-token \
        PG_POOL_MAX=1 LOG_LEVEL=info -o none
    unset DB RURL RTOK REG REG_ARGS
    ```
    If the image is a `ghcr.io` one, check the job now instead of waiting
    for the schedule. `az containerapp job start -n "$APP-worker" -g "$RG"`
    runs one execution. About a minute later,
    `az containerapp job execution list -n "$APP-worker" -g "$RG" -o table`
    should show it `Succeeded`. An execution that stays `Running` with no
    logs usually means a failed pull: compare the job's registries with the
    app's.
    Real AI briefs and SOS emails need more on this job (`SUMMARY_*`,
    `SMTP_URL` / `EMAIL_FROM`:
    `az containerapp job secret set -n "$APP-worker" -g "$RG" --secrets ...`
    plus the matching env vars). Unset, summaries fall back to the
    deterministic stand-in and SOS email logs stay `PENDING`. Expiry needs
    nothing beyond the database. Voice-note transcription runs in the web
    app, not here: it needs `SUMMARY_API_KEY` (as a secret),
    `SUMMARY_BASE_URL` and `TRANSCRIBE_MODEL` on the **app**
    (`az containerapp secret set` / `az containerapp update --set-env-vars`).

    Push needs one production key pair on **both** the app and this job
    (ADR-0017). Make it on your own machine, and never reuse a developer's:
    `pnpm --filter @project/services exec web-push generate-vapid-keys`.
    Use a `mailto:` subject the team reads. Then, with each value entered at
    a hidden prompt:
    ```bash
    read -s -p "WEB_PUSH_PUBLIC_KEY: " PUB; echo
    read -s -p "WEB_PUSH_PRIVATE_KEY: " PRIV; echo
    SUBJ="mailto:team-address@example.com"
    VARS=(WEB_PUSH_PUBLIC_KEY="$PUB" WEB_PUSH_PRIVATE_KEY=secretref:web-push-private-key WEB_PUSH_SUBJECT="$SUBJ")
    az containerapp job secret set -n "$APP-worker" -g "$RG" --secrets web-push-private-key="$PRIV" -o none
    az containerapp job update -n "$APP-worker" -g "$RG" --set-env-vars "${VARS[@]}" -o none
    az containerapp secret set -n "$APP" -g "$RG" --secrets web-push-private-key="$PRIV" -o none
    az containerapp update -n "$APP" -g "$RG" --set-env-vars "${VARS[@]}" -o none
    unset PUB PRIV SUBJ VARS
    ```
    The app's update starts a new revision. `/api/health` should then show
    `push.source: "web-push"`. If a typo leaves the set partial, the
    revision fails its probe and the old one keeps serving.
11. Run the deploy: `gh workflow run deploy.yml --ref main`. Expect it to
    build and push the image, then fail at "Migrate". The new package is
    private, so Azure can't pull it yet.
12. Make the image public: the org's *Packages* → `team3-safewatch/web` → *Package
    settings* → *Change visibility* → Public.
13. Re-run the deploy (`gh run rerun --failed "$(gh run list --workflow deploy.yml -L 1 --json databaseId -q '.[0].databaseId')"`)
    and expect it green. "Migrate" applies every migration to the empty
    database.
14. Get the public address and check it:
    `FQDN=$(az containerapp show -n "$APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)`
    `curl -s "https://$FQDN/api/health"` → `db: "ok"` and
    `safetyFacilities.status: "configured"`
15. On GitHub, create a **production** OAuth app (Settings → Developer
    settings → OAuth Apps): homepage `https://$FQDN`, callback
    `https://$FQDN/api/auth/callback/github`. Generate a client secret.
16. Store its id and secret (`read -s GH_ID; read -s GH_SECRET` first), then
    restart so the revision reads them:
    `az containerapp secret set -n "$APP" -g "$RG" --secrets github-id="$GH_ID" github-secret="$GH_SECRET"`
    `az containerapp revision restart -n "$APP" -g "$RG" --revision "$(az containerapp show -n "$APP" -g "$RG" --query properties.latestReadyRevisionName -o tsv)"`
17. Set a budget alert: Cost Management → Budgets → $5, email alert.

## Verify it worked

- `curl -s "https://$FQDN/api/health"` reports `db: "ok"` and
  `safetyFacilities.status: "configured"`.
- Signing in with GitHub on `https://$FQDN` works, and the session cookie is
  `__Secure-authjs.session-token`.
- A write from the app succeeds — save a location, or add an emergency
  contact. A `403 FORBIDDEN` reading "Untrusted request origin." means
  `AUTH_URL` is unset or doesn't match the address in the browser's bar.
- A one-line PR, merged, reaches the live URL in under 10 minutes.
- Within five minutes of a green deploy,
  `az containerapp job execution list -n "$APP-worker" -g "$RG" -o table`
  shows an execution, and it ends `Succeeded`. The feed then holds incidents
  a city source wrote, not only self-reported ones.

## If this didn't work

- `az ad app create` is refused: your tenant doesn't let you register apps
  (common on school-managed accounts). Ask the tenant admin, or use a
  subscription in a tenant you control.
- "Migrate" fails at step 13: read the execution's logs with
  `az containerapp job logs show -n "$APP-migrate" -g "$RG" --container "$APP-migrate"`.
  `Could not reach` means the Postgres firewall or the job's `DATABASE_URL`.
- `/api/health` doesn't say `db: "ok"` at step 14: read the logs with
  `az containerapp logs show -n "$APP" -g "$RG" --follow`.
  `Could not reach` means the Postgres firewall or `DATABASE_URL`.
- Writes answer `403 FORBIDDEN` while reads work: `AUTH_URL` must equal the
  origin in the address bar. Check it with
  `az containerapp show -n "$APP" -g "$RG" --query "properties.template.containers[0].env[?name=='AUTH_URL'].value" -o tsv`
  and correct it with
  `az containerapp update -n "$APP" -g "$RG" --set-env-vars AUTH_URL=https://<address-in-the-bar>`.
- Anything else: stop and get help — don't widen the Postgres firewall to
  "everyone" to make it work.

## Related

- Spec of the system being operated on: `docs/specs/deploy.md`
- What to do when a deploy goes wrong later: `docs/runbooks/rollback-bad-deploy.md`


<!-- /coderabbit-ai-generated:v1 -->