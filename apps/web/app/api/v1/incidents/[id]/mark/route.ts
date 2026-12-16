/**
 * COMMUNITY REPORT CLOSURE ROUTE
 * Endpoint: /api/v1/incidents/[id]/mark
 * Behavior: docs/specs/incidents/still-there.md
 *
 * Proximity voting is paused (ADR-0026): a position in the body is accepted
 * and ignored. Only the report's own author can close it.
 *
 * 1. PUT    { answer }: the reporter closes their report with NOT_THERE.
 *    200 with the report's counts and the caller's answer.
 * 2. DELETE: take the caller's own answer back. 200 with the counts. Never
 *    changes the report's state.
 *
 * Errors, always { error: { code, message } }:
 *   400 VALIDATION_ERROR malformed id or body
 *   401 UNAUTHORIZED     no session
 *   403 NOT_MARKABLE     an official incident, another user's report, or a
 *                        confirmation; its source or its reporter ends it
 *   404 NOT_FOUND        no incident has that id
 *   409 CONFLICT         the report is already closed
 *   500 INTERNAL_ERROR   anything else
 *
 * Nothing below logs the request body.
 */
import { trustedWrite, forbiddenOrigin } from "../../../../origin";
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import {
  GetIncidentByIdSchema,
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
