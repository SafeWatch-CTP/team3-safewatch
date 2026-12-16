/*
 * The origin gate for custom writes: a request proves it came from this app,
 * or it is refused. Fails closed when AUTH_URL is missing or unusable, so an
 * unconfigured deployment accepts no write at all (ADR-0025).
 */
export function trustedWrite(request: Request): boolean {
  const configured = process.env.AUTH_URL ??
    (process.env.NODE_ENV === "development" ? "http://localhost:3000" : undefined);
  if (!configured) return false;
  try {
    const url = new URL(configured);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username && !url.password && request.headers.get("origin") === url.origin;
  } catch {
    return false;
  }
}

export function forbiddenOrigin() {
  return Response.json(
    { error: { code: "FORBIDDEN", message: "Untrusted request origin." } },
    { status: 403 },
  );
}
