/**
 * ONE ROUND, THEN EXIT
 * The worker's production entrypoint: a scheduled Container Apps Job starts
 * the web image with this file as its command, it runs one round of each loop
 * and ends. index.ts stays for `pnpm dev`, and it cannot be the job's command:
 * it polls a job queue that only Azurite serves locally.
 * Behavior: docs/specs/incidents/public-feed-ingestion.md
 */

import { prisma } from "@project/db";
import { log } from "@project/log";
import { runIngestRound } from "./ingest/run";
import { runSummaryRound } from "./summaries";
import { runSosEmailRound } from "./sos-email";

async function main() {
  // Ingest first, so the summary phase picks up what this round wrote rather
  // than waiting for the next execution.
  await runIngestRound();
  await runSummaryRound();
  // Last: a slow mail server must not delay ingest or summaries.
  await runSosEmailRound();
}

main()
  .catch((err) => {
    // runIngestRound handles its own failures per source and per record, so
    // what reaches here is a summary round or a lost database. Exiting
    // non-zero is what makes the execution show as Failed in the job's
    // history rather than quietly Succeeded.
    log.error({ err: String(err) }, "worker round failed");
    process.exit(1);
  })
  // Prisma holds a connection pool: without this the process stays alive after
  // the last await and the execution runs until the job's replica timeout
  // kills it. Same shape as apps/migrate/src/seed.ts.
  .finally(() => prisma.$disconnect());
