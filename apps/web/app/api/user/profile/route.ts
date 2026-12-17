import { trustedWrite, forbiddenOrigin } from "../../origin";
import { AuthenticationRequiredError, ageBlockCookie, currentUserId } from "@project/auth";
import {
  CompleteUserProfileSchema,
  completeUserProfile,
  deleteUnderageAccount,
} from "@project/domain";

// The public origin decides, not the request: behind the container proxy the
// app itself is reached over http.
function servedOverHttps(request: Request): boolean {
  try {
    return new URL(process.env.AUTH_URL ?? request.url).protocol === "https:";
  } catch {
    return true;
  }
}

export async function PATCH(request: Request) {
  try {
    const userId = await currentUserId("onboarding");
    if (!trustedWrite(request)) return forbiddenOrigin();
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return Response.json(
        { error: { code: "BAD_REQUEST", message: "Invalid JSON body." } },
        { status: 400 },
      );
    }

    const parsed = CompleteUserProfileSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Invalid profile.",
          },
        },
        { status: 400 },
      );
    }

    const outcome = await completeUserProfile(userId, parsed.data);
    // Under 13: the account and everything it holds go before the answer is
    // sent, and the browser is marked. Neutral on purpose: nothing in the
    // response names the minimum age (docs/specs/auth/github-oauth.md).
    if (outcome === "not_eligible") {
      await deleteUnderageAccount(userId);
      return Response.json(
        { error: { code: "NOT_ELIGIBLE", message: "Sign-up couldn't be completed." } },
        { status: 403, headers: { "Set-Cookie": ageBlockCookie(servedOverHttps(request)) } },
      );
    }
    if (outcome === "not_found") {
      return Response.json(
        { error: { code: "NOT_FOUND", message: "User not found." } },
        { status: 404 },
      );
    }

    return Response.json({ success: true });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return Response.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication is required." } },
        { status: 401 },
      );
    }

    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return Response.json(
        {
          error: {
            code: "CONFLICT",
            message: "Phone number is already registered.",
          },
        },
        { status: 409 },
      );
    }

    console.error("user-profile-update-error", error);
    return Response.json(
      { error: { code: "INTERNAL_ERROR", message: "Something went wrong." } },
      { status: 500 },
    );
  }
}
