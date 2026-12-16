/**
 * ALERT STATE ROUTE
 * Endpoint: /api/v1/alerts/[id]/state
 * Behavior: docs/specs/alerts/alert-feed.md
 *
 * PUT { state: "inbox" | "read" | "dismissed" }: move one of the caller's own
 * alerts between the feed's three views. 200 with { state }.
 *
 * Errors, always { error: { code, message } }:
 *   400 VALIDATION_ERROR malformed id or body
 *   401 UNAUTHORIZED     no session
 *   403 FORBIDDEN        the request did not come from this app's origin
 *   404 NOT_FOUND        no alert of this user's has that id
 *   500 INTERNAL_ERROR   anything else
 *
 * The id is an AlertLog id — one user's copy of an alert — never an Alert id.
 * Ownership is part of the UPDATE's WHERE, so another user's row matches
 * nothing and answers 404: a probe cannot tell a missing alert from one it is
 * not allowed to touch.
 */
import { trustedWrite, forbiddenOrigin } from "../../../../origin";
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { AlertLogIdSchema, AlertStateSchema, setAlertState } from "@project/domain";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const error = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

export async function PUT(request: Request, { params }: Params) {
  try {
    const userId = await currentUserId();
    if (!trustedWrite(request)) return forbiddenOrigin();

    const id = AlertLogIdSchema.safeParse(await params);
    if (!id.success) return error(400, "VALIDATION_ERROR", "Invalid alert id.");

    const body = await request.json().catch(() => null);
    const parsed = AlertStateSchema.safeParse(body);
    if (!parsed.success) {
      return error(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid state.");
    }

    const state = await setAlertState(userId, id.data.id, parsed.data.state);
    if (!state) return error(404, "NOT_FOUND", "Alert not found.");

    return Response.json({ state });
  } catch (caught) {
    if (caught instanceof AuthenticationRequiredError) {
      return error(401, "UNAUTHORIZED", "Authentication is required.");
    }
    console.error("alert-state-error", caught);
    return error(500, "INTERNAL_ERROR", "Something went wrong.");
  }
}
