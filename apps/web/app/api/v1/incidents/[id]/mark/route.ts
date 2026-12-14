import { trustedWrite, forbiddenOrigin } from "../../../../origin";
/**
 * STILL THERE / NOT THERE ROUTE
 * Endpoint: /api/v1/incidents/[id]/mark
 * Behavior: docs/specs/incidents/still-there.md
 *
 * 1. PUT    { answer, latitude?, longitude? }: answer, or switch answers.
 *    200 with the report's counts and the caller's answer.
 * 2. DELETE: take the caller's answer back. 200 with the counts.
 *
 * Errors, always { error: { code, message } }:
 *   400 VALIDATION_ERROR malformed id or body, or no position when one is needed
 *   401 UNAUTHORIZED     no session
 *   403 NOT_MARKABLE     an official incident; its source opens and closes it
 *   403 TOO_FAR          more than MARK_RADIUS_MILES from the report
 *   404 NOT_FOUND        no incident has that id
 *   409 CONFLICT         the report is already closed
 *   500 INTERNAL_ERROR   anything else
 *
 * The position in the body is used for the distance check and dropped: it is
 * not stored and not logged. Nothing below logs the request body.
 */
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import {
  GetIncidentByIdSchema,
  MARK_RADIUS_MILES,
  MarkIncidentSchema,
  markIncident,
  unmarkIncident,
  type MarkRefusal,
} from "@project/domain";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const error = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

const REFUSALS: Record<MarkRefusal, () => Response> = {
  NOT_FOUND: () => error(404, "NOT_FOUND", "Incident not found."),
  NOT_MARKABLE: () => error(403, "NOT_MARKABLE", "This incident can't be marked."),
  CLOSED: () => error(409, "CONFLICT", "This report is already closed."),
  POSITION_REQUIRED: () =>
    error(400, "VALIDATION_ERROR", "Your location is needed to check you're near this report."),
  TOO_FAR: () =>
    error(403, "TOO_FAR", `You need to be within ${MARK_RADIUS_MILES} mi of this report to answer.`),
};

function failure(tag: string, caught: unknown) {
  if (caught instanceof AuthenticationRequiredError) {
    return error(401, "UNAUTHORIZED", "Authentication is required.");
  }
  console.error(tag, caught);
  return error(500, "INTERNAL_ERROR", "Something went wrong.");
}

async function parseId(params: Params["params"]) {
  return GetIncidentByIdSchema.safeParse(await params);
}

export async function PUT(request: Request, { params }: Params) {
  try {
    const userId = await currentUserId();
    if (!trustedWrite(request)) return forbiddenOrigin();

    const id = await parseId(params);
    if (!id.success) return error(400, "VALIDATION_ERROR", "Invalid incident id.");

    const body = await request.json().catch(() => null);
    const parsed = MarkIncidentSchema.safeParse(body);
    if (!parsed.success) {
      return error(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid answer.");
    }

    const outcome = await markIncident(userId, id.data.id, parsed.data);
    if (!outcome.ok) return REFUSALS[outcome.reason]();

    return Response.json(outcome.summary);
  } catch (caught) {
    return failure("incident-mark-error", caught);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const userId = await currentUserId();
    if (!trustedWrite(_request)) return forbiddenOrigin();

    const id = await parseId(params);
    if (!id.success) return error(400, "VALIDATION_ERROR", "Invalid incident id.");

    const summary = await unmarkIncident(userId, id.data.id);
    if (!summary) return REFUSALS.NOT_FOUND();

    return Response.json(summary);
  } catch (caught) {
    return failure("incident-unmark-error", caught);
  }
}
