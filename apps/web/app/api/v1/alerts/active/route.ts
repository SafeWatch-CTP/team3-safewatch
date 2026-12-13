/**
 * ACTIVE SOS ROUTE
 * Endpoint: /api/v1/alerts/active
 * Behavior: docs/specs/alerts/sos-resolve.md
 *
 * GET: the current user's unresolved SOS, or null. 200 with { alert }.
 *
 * Errors, always { error: { code, message } }:
 *   401 UNAUTHORIZED   no session
 *   500 INTERNAL_ERROR anything else
 *
 * The dial asks this on open so it can offer the right action. Answering with
 * a null alert is a normal answer, not an error: most of the time there is no
 * SOS to resolve.
 */
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { findActiveSosAlert } from "@project/domain";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await currentUserId();

    return Response.json({ alert: await findActiveSosAlert(userId) });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return Response.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication is required." } },
        { status: 401 }
      );
    }

    console.error("sos-active-error", error);

    return Response.json(
      { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
      { status: 500 }
    );
  }
}
