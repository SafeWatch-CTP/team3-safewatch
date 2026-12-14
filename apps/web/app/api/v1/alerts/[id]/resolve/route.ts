import { trustedWrite, forbiddenOrigin } from "../../../../origin";
/**
 * RESOLVE SOS ROUTE
 * Endpoint: /api/v1/alerts/[id]/resolve
 * Behavior: docs/specs/alerts/sos-resolve.md
 *
 * PUT: mark the current user's own SOS resolved. 200 with the alert.
 *      Resolving one that is already resolved succeeds and changes nothing,
 *      so a retried request is safe.
 *
 * Errors, always { error: { code, message } }:
 *   401 UNAUTHORIZED   no session
 *   404 NOT_FOUND      no SOS of this user's has that id
 *   500 INTERNAL_ERROR anything else
 *
 * An unknown id, another user's id, and an id that is not an SOS are one
 * answer: 404. Which it was would say what exists. docs/specs/web.md
 */
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { resolveSosAlert } from "@project/domain";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PUT(_request: Request, { params }: Params) {
  try {
    const userId = await currentUserId();
    if (!trustedWrite(_request)) return forbiddenOrigin();
    const { id } = await params;

    const alert = await resolveSosAlert(userId, id);

    if (!alert) {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "SOS alert not found." } },
        { status: 404 }
      );
    }

    return Response.json(alert);
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return Response.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication is required." } },
        { status: 401 }
      );
    }

    console.error("sos-resolve-error", error);

    return Response.json(
      { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
      { status: 500 }
    );
  }
}
