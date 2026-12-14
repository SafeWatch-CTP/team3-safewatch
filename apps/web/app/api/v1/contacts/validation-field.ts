import type { ZodIssue } from "zod";

// The `field` a 400 VALIDATION_ERROR may carry (ADR-0024): the top-level
// request-body key the first issue is about. None when the issue concerns
// the body as a whole (an empty path, or an array index) or a key the
// client did not send, such as the route's own id.
export function issueField(issue: ZodIssue | undefined, notInBody: readonly string[] = []): string | undefined {
  const key = issue?.path[0];
  if (typeof key !== "string" || notInBody.includes(key)) return undefined;
  return key;
}
