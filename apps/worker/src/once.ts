/**
 * ONE ROUND, THEN EXIT
 * The worker's production entrypoint: a scheduled Container Apps Job starts
 * the web image with this file as its command, it runs one round of each loop
 * and ends. index.ts stays for `pnpm dev`, and it cannot be the job's command:
 * it polls a job queue that only Azurite serves locally.
 * Behavior: docs/specs/deploy.md
 */

import { prisma } from "@project/db";
import { log } from "@project/log";
import { ONCE_ROUNDS, runRounds } from "./rounds";

runRounds(ONCE_ROUNDS)
  .then(({ failed }) => {
    // A non-zero exit is what makes the execution show as Failed in the job's
    // history rather than quietly Succeeded. exitCode, not process.exit(), so
    // the disconnect below still runs.
    if (failed.length > 0) process.exitCode = 1;
  })
  .catch((err) => {
    // runRounds catches every round's throw, so reaching here is a bug in the
    // runner itself.
    log.error({ err: String(err) }, "worker execution failed");
    process.exitCode = 1;
  })
  // Prisma holds a connection pool: without this the process stays alive after
  // the last await and the execution runs until the job's replica timeout
  // kills it. Same shape as apps/migrate/src/seed.ts.
  .finally(() => prisma.$disconnect());
