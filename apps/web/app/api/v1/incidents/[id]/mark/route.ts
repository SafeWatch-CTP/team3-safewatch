import { trustedWrite, forbiddenOrigin } from "../../../../origin";
// Only the authenticated reporter can close a community report.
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
