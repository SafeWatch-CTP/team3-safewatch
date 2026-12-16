import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// A route with no identity check hands out other people's data, and nothing
// else in the suite can see it: middleware does not exist, so every route
// asks for itself. This scan fails when a new one forgets.
const API_DIR = path.resolve(import.meta.dirname, "../../apps/web/app/api");

// Public by design: health is a liveness probe, the Auth.js handler *is* the
// sign-in flow, and retired registration returns a constant 410.
const PUBLIC_ROUTES = [
  "auth/[...nextauth]/route.ts",
  "health/route.ts",
  "v1/auth/register/route.ts",
];

const routeFiles = readdirSync(API_DIR, { recursive: true })
  .map((entry) => String(entry).split(path.sep).join("/"))
  .filter((file) => file.endsWith("route.ts"))
  .sort();

const protectedRoutes = routeFiles.filter((file) => !PUBLIC_ROUTES.includes(file));

// A write route that skips the origin check accepts anything that carries the
// session cookie, whatever site sent it (ADR-0025). Same shape as the identity
// scan above: the routes that can change something are found by what they
// export, so a new one cannot arrive unexamined.
// Every form Next.js accepts: a function, a variable, or a re-export by name.
const WRITE_METHOD = String.raw`(?:POST|PUT|PATCH|DELETE)\b`;
const MUTATING = new RegExp(
  String.raw`export\s+(?:async\s+)?function\s+${WRITE_METHOD}` +
    String.raw`|export\s+(?:const|let|var)\s+${WRITE_METHOD}` +
    // An exported name is `NAME` or `local as NAME`, followed by `,` or `}`.
    String.raw`|export\s*\{(?:[^}]*,)?\s*(?:\w+\s+as\s+)?${WRITE_METHOD}\s*(?:,[^}]*)?\}`,
);

const writeRoutes = protectedRoutes.filter((file) =>
  MUTATING.test(readFileSync(path.join(API_DIR, file), "utf8")),
);

describe("API write route origins", () => {
  it("scans the write routes it expects to find", () => {
    expect(writeRoutes.length).toBeGreaterThanOrEqual(8);
  });

  it.each([
    "export async function POST(request: Request) {",
    "export function DELETE() {",
    "export const PUT = async (request: Request) => Response.json({});",
    "export let PATCH = handler;",
    "export { handler as POST };",
    "export { handler as GET, handler as DELETE };",
    'export { POST } from "./handlers";',
  ])("finds a write handler declared as `%s`", (source) => {
    expect(MUTATING.test(source)).toBe(true);
  });

  it.each([
    "export async function GET() {",
    "export const GET = async () => Response.json({});",
    "export { handler as GET };",
    "export { POST as handler };",
    'export const dynamic = "force-dynamic";',
    "export const POSTCODE_PATTERN = /\\d{5}/;",
  ])("passes over `%s`", (source) => {
    expect(MUTATING.test(source)).toBe(false);
  });

  it.each(writeRoutes)("%s proves the request's origin", (file) => {
    const source = readFileSync(path.join(API_DIR, file), "utf8");

    expect(
      source,
      `${file} changes something and must call trustedWrite() — see docs/adr/0025-writes-prove-their-origin.md`,
    ).toContain("trustedWrite(");
  });
});

describe("API route protection", () => {
  it("scans the route files it expects to find", () => {
    expect(routeFiles).toEqual(expect.arrayContaining(PUBLIC_ROUTES));
    expect(protectedRoutes.length).toBeGreaterThan(0);
  });

  it.each(protectedRoutes)("%s derives the user from the session", (file) => {
    const source = readFileSync(path.join(API_DIR, file), "utf8");

    expect(
      source,
      `${file} is a protected route and must derive identity via currentUserId() — add it, or add the path to PUBLIC_ROUTES with a reason`,
    ).toContain("currentUserId(");
  });

  it.each(PUBLIC_ROUTES)("%s is still present, so the allowlist cannot rot", (file) => {
    expect(routeFiles).toContain(file);
  });
});
