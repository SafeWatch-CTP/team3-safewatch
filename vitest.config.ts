import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: "node",
    env: { AUTH_URL: "http://localhost:3000" },
    include: ["tests/**/*.test.ts"],
    // Each integration file boots its own PGlite and applies every migration
    // in beforeAll. With every file running in parallel that setup alone can
    // pass the 10 s default, and which suite times out changes from run to
    // run. Test bodies keep the default 5 s limit.
    hookTimeout: 30_000,
    // next-auth imports "next/server", and Next ships no package.json#exports
    // map — Node's ESM resolver can't find it. Inlining lets Vite resolve it.
    server: { deps: { inline: ["next-auth"] } },
  },
  resolve: {
    // There is no request scope in a test, so `next/headers` throws. The stub
    // lets a test supply the cookie that Auth.js reads.
    alias: {
      "next/headers": path.resolve(here, "tests/support/next-headers.ts"),
    },
  },
});
