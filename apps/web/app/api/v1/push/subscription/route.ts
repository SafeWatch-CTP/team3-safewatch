/**
 * PUSH SUBSCRIPTION ROUTE
 * Endpoint: /api/v1/push/subscription
 *
 * PUT    — stores this browser's Web Push subscription for the current user.
 *          An owner may refresh its keys; another account gets 404 and has to
 *          subscribe afresh. The endpoint must be on a known browser push
 *          service (400 otherwise). 200 { endpoint }.
 * DELETE — removes the endpoint if the current user owns it. 204; unknown or
 *          another user's endpoint is 404.
 *
 * The user comes from currentUserId(), never from the body.
 * Spec: docs/specs/alerts/nearby-incident-push.md
 */
import { trustedWrite, forbiddenOrigin } from "../../../origin";
import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import {
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
  removePushSubscription,
  savePushSubscription,
} from "@project/domain";
import { isPushServiceEndpoint } from "@project/services";
import type { z } from "zod";

export const dynamic = "force-dynamic";

const errorResponse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

// The body, parsed and validated, or the 400 to send instead.
async function readBody<T extends z.ZodTypeAny>(
  request: Request,
  schema: T,
  fallback: string
): Promise<{ data: z.infer<T> } | { response: Response }> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return { response: errorResponse(400, "VALIDATION_ERROR", "Request body must be valid JSON.") };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return { response: errorResponse(400, "VALIDATION_ERROR", parsed.error.issues[0]?.message ?? fallback) };
  }
  return { data: parsed.data };
}

function failure(error: unknown, label: string) {
  if (error instanceof AuthenticationRequiredError) {
    return errorResponse(401, "UNAUTHORIZED", "Authentication is required.");
  }
  console.error(label, error);
  return errorResponse(500, "INTERNAL_ERROR", "Something went wrong.");
}

export async function PUT(request: Request) {
  try {
    const userId = await currentUserId();
    if (!trustedWrite(request)) return forbiddenOrigin();
    const body = await readBody(request, pushSubscriptionSchema, "Invalid push subscription.");
    if ("response" in body) return body.response;
    // The worker will POST to this URL, so it must be a browser push service.
    if (!isPushServiceEndpoint(body.data.endpoint)) {
      return errorResponse(400, "VALIDATION_ERROR", "endpoint is not a known push service.");
    }

    const saved = await savePushSubscription(userId, body.data);
    if (!saved) return errorResponse(404, "NOT_FOUND", "Push subscription not found.");
    return Response.json(saved);
  } catch (error) {
    return failure(error, "push-subscribe-error");
  }
}

export async function DELETE(request: Request) {
  try {
    const userId = await currentUserId();
    if (!trustedWrite(request)) return forbiddenOrigin();
    const body = await readBody(request, pushUnsubscribeSchema, "Invalid push subscription.");
    if ("response" in body) return body.response;

    if (!(await removePushSubscription(userId, body.data.endpoint))) {
      return errorResponse(404, "NOT_FOUND", "Push subscription not found.");
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    return failure(error, "push-unsubscribe-error");
  }
}
