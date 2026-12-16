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
 *   - Returns 201 with the created incident. Once the response is sent, pushes
 *     the report to subscribed users nearby (after()), so they hear within
 *     seconds and the reporter never waits on it.
 *
 *    Errors:
 *      - 401 no logged-in user | 500 anything unexpected
 *      - Always shaped as {error: {code, message}}
 *
 * See docs/specs/incidents/self-report.md.
 *
 * 2. GET /api/v1/incidents
 *   - The home map's refresh read: the same list the page loads with
 *     (listMapIncidents: located incidents only, same order), each item cut to the map's fields by
 *     toMapIncident. Never cached.
 *   - 401 signed out | 500 a failed read, in the one error shape.
 *   - See docs/specs/incidents/incident-map.md, "Refresh".
 */
import { trustedWrite, forbiddenOrigin } from "../../origin";
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { createSelfReport, CreateSelfReportSchema, listMapIncidents } from "@project/domain";
import { notifyAboutReport } from "@project/nearby-push";
import { webPushEnabled } from "@project/services";
import { after } from "next/server";
import { toMapIncident } from "../../../_components/incident-map-model";

export const dynamic = "force-dynamic";

// Pushes the report to users nearby once the 201 has gone out
// (docs/specs/alerts/nearby-incident-push.md, ADR-0022). A failure is logged
// and only loses this send: the worker's sweep delivers it 2 to 7 minutes
// later.
function pushToNearbyUsers(incidentId: string) {
    if (!webPushEnabled()) return;
    after(async () => {
        try {
            await notifyAboutReport(incidentId);
        } catch (error) {
            console.error("incident-report-push-error", { incidentId, error: String(error) });
        }
    });
}

export async function GET() {
    try {
        await currentUserId();
        const incidents = (await listMapIncidents()).map(toMapIncident);
        return Response.json({ incidents }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) {
            return Response.json(
                { error: { code: "UNAUTHORIZED", message: "Authentication is required." } },
                { status: 401 }
            );
        }
        console.error("incident-map-refresh-error", error);
        return Response.json(
            { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
            { status: 500 }
        );
    }
}

export async function POST(request: Request) {
    try {
        const userId = await currentUserId();
        if (!trustedWrite(request)) return forbiddenOrigin(); // FIRST — before the body is read
        const body = await request.json().catch(() => null);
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
        if (!incident) {
            return Response.json(
                { error: { code: "RATE_LIMITED", message: "Too many reports. Retry in one minute." } },
                { status: 429, headers: { "Retry-After": "60" } },
            );
        }
        pushToNearbyUsers(incident.id);
        return Response.json(incident, { status: 201 });
    } catch (error) {
        if (error instanceof AuthenticationRequiredError) {
            return Response.json(
                { error: { code: "UNAUTHORIZED", message: "Authentication is required." } },
                { status: 401 }
            );
        }
        console.error("incident-self-report-error", error);
        return Response.json(
            { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
            { status: 500 }
        );
    }
}
