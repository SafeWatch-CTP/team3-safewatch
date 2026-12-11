import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { NoEmergencyContactsError, triggerSosAlert, triggerSosAlertSchema } from "@project/domain";
import { enqueueSosTriggered } from "@project/services";

export const dynamic = "force-dynamic";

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
      await enqueueSosTriggered(alert.id);
    } catch (error) {
      console.error("sos-enqueue-error", error);
    }

    return Response.json(alert, { status: 201 });
  } catch (error) {
    if (error instanceof NoEmergencyContactsError) {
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
