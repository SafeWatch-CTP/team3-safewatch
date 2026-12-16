// Options for the pg pool behind Prisma in dev and prod. Kept apart from
// client.ts, which connects on import, so they can be tested on their own.
// Why these values: docs/specs/deploy.md, "Behavior".

import type { PoolConfig } from "pg";

// Longer than the map's 15 s poll, so a refresh reuses the open connection;
// shorter than the ~4 min after which Azure's outbound NAT drops idle flows.
export const POOL_IDLE_TIMEOUT_MS = 120_000;

type PoolEnv = Record<string, string | undefined>;

export function poolOptions(env: PoolEnv, localDevUrl: string): PoolConfig {
  return {
    connectionString: env.DATABASE_URL ?? localDevUrl,
    max: Number(env.PG_POOL_MAX ?? Number(env.DATABASE_URL ? 1 : 5)),
    idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
  };
}
