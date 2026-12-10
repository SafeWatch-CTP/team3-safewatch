#!/usr/bin/env bash
# Point the worker job at the image this deploy built (ADR-0018). The job runs
# on its own schedule, so there is nothing to wait for: the next tick picks up
# the new image. A job that doesn't exist is a warning, not a failure, because
# the web app has to stay deployable in a repo that hasn't provisioned one.
# Needs: WORKER_JOB, RG, IMAGE, and a signed-in az.
set -euo pipefail

if az containerapp job show -n "$WORKER_JOB" -g "$RG" -o none 2>/dev/null; then
  az containerapp job update -n "$WORKER_JOB" -g "$RG" --image "$IMAGE" -o none
  echo "Worker job $WORKER_JOB now runs $IMAGE."
else
  echo "::warning::Worker job $WORKER_JOB not found, so nothing ingests. Create it: docs/runbooks/provision-production.md."
fi
