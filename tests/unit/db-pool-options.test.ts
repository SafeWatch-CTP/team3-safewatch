import { describe, expect, it } from "vitest";
import { POOL_IDLE_TIMEOUT_MS, poolOptions } from "../../packages/db/src/pool-options";
import { MAP_REFRESH_MS } from "../../apps/web/app/_components/incident-poller";

const LOCAL = "postgresql://local";
const AZURE_NAT_IDLE_MS = 4 * 60_000;

describe("pg pool options", () => {
  it("keeps the connection open across a map refresh", () => {
    // pg's default (10 s) is shorter than the poll, so every refresh reconnected.
    expect(poolOptions({}, LOCAL).idleTimeoutMillis).toBeGreaterThan(MAP_REFRESH_MS);
  });

  it("closes it before Azure's outbound NAT would drop it silently", () => {
    expect(POOL_IDLE_TIMEOUT_MS).toBeLessThan(AZURE_NAT_IDLE_MS);
  });

  it("holds one connection against a server unless PG_POOL_MAX says otherwise", () => {
    expect(poolOptions({ DATABASE_URL: "postgresql://azure" }, LOCAL).max).toBe(1);
    expect(poolOptions({ DATABASE_URL: "postgresql://azure", PG_POOL_MAX: "3" }, LOCAL).max).toBe(3);
    expect(poolOptions({}, LOCAL)).toMatchObject({ connectionString: LOCAL, max: 5 });
  });
});
