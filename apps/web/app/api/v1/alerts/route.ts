import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import {
  NoEmergencyContactsError,
  SosRecentlyTriggeredError,
  triggerSosAlert,
  triggerSosAlertSchema,
} from "@project/domain";
import { enqueueSosTriggered } from "@project/services";

export const dynamic = "force-dynamic";

// An SOS answer never waits on the queue. A queue that is slow or unreachable
// costs this much and no more; the worker's sweep is what still delivers the
// logs. docs/specs/alerts/sos-email.md
const ENQUEUE_TIMEOUT_MS = 2_000;

export async function POST(request: Request) {
  try {
    const userId = await currentUserId();

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: { code: "VALIDATION_ERROR", message: "Request body must be valid JSON." } },
        { status: 400 }
      );
    }

    const parsed = triggerSosAlertSchema.safeParse(body);

    if (!parsed.success) {
      return Response.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Invalid SOS payload.",
          },
        },
        { status: 400 }
      );
    }

    const alert = await triggerSosAlert(userId, parsed.data);

    // Queued after the commit, and never fatal: a queue outage must not turn a
    // recorded SOS into a 500, and the next sweep picks the logs up anyway.
    // docs/specs/alerts/sos-email.md
    try {
      await Promise.race([
        enqueueSosTriggered(alert.id),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("enqueue timed out")), ENQUEUE_TIMEOUT_MS)
        ),
      ]);
    } catch (error) {
      console.error("sos-enqueue-error", error);
    }

    return Response.json(alert, { status: 201 });
  } catch (error) {
    // Both are the user being told why this SOS was not recorded, not a
    // fault: 409 and the one error shape. docs/specs/alerts/sos-button.md
    if (error instanceof NoEmergencyContactsError || error instanceof SosRecentlyTriggeredError) {
      return Response.json(
        { error: { code: error.code, message: error.message } },
        { status: 409 }
      );
    }

    console.error("sos-trigger-error", error);

    if (error instanceof AuthenticationRequiredError) {
      return Response.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication is required." } },
        { status: 401 }
      );
    }

    return Response.json(
      { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
      { status: 500 }
    );
  }
}
