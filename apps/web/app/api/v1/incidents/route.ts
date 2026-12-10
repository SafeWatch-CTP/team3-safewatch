/**
 * INCIDENT ROUTE - SELF REPORT
 * Endpoint: /api/v1/incidents
 *
 * What does this route do?
 *  - Lets a logged in user put an incident on the map themselves, so a hazard the
 *    city hasn't logged still reaches the people near it.
 *  - This is the only way a community report enters the system.
 *
 * 1. POST /api/v1/incidents
 *   - The reporter comes from currentUserId(), never the body. A userId in the body
 *     is ignored rather than rejected, so a probe learns nothing from the response.
 *   - The body is checked against CreateSelfReportSchema first, bad input returns
 *     400 VALIDATION_ERROR before it can touch the database.
 *   - source, status, createdAt and the reporter id are set by createSelfReport;
 *     externalId and verifiedAt stay null, which is what marks it a community
 *     report rather than a confirmed one.
 *   - Returns 201 with the created incident. Queues an incident.reported job
 *     on the way, without waiting, so the worker pushes it to users nearby.
 *
 *    Errors:
 *      - 401 no logged-in user | 500 anything unexpected
 *      - Always shaped as {error: {code, message}}
 *
 * See docs/specs/incidents/self-report.md.
 */
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { createSelfReport, CreateSelfReportSchema } from "@project/domain";
import { enqueueIncidentReported, webPushEnabled } from "@project/services";

export const dynamic = "force-dynamic";

// Hands the report to the worker, which pushes it to users nearby
// (docs/specs/alerts/nearby-incident-push.md). Not awaited: the 201 never
// waits on the queue, and a failure only loses the push.
function queueNearbyPush(incidentId: string) {
    if (!webPushEnabled()) return;
    try {
        enqueueIncidentReported(incidentId).catch((error) => {
            console.error("incident-report-push-queue-error", { incidentId, error: String(error) });
        });
    } catch (error) {
        console.error("incident-report-push-queue-error", { incidentId, error: String(error) });
    }
}

export async function POST(request: Request) {
    try {
        const userId = await currentUserId(); // FIRST — before the body is read
        const body = await request.json();
        const parsed = CreateSelfReportSchema.safeParse(body);

        if (!parsed.success) {
            return Response.json(
                {
                    error: {
                        code: "VALIDATION_ERROR",
                        message: parsed.error.issues[0]?.message ?? "Invalid report.",
                    },
                },
                { status: 400 }
            );
        }

        const incident = await createSelfReport(userId, parsed.data);
        queueNearbyPush(incident.id);
        return Response.json(incident, { status: 201 });
    } catch (error) {
        console.error("incident-self-report-error", error);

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
