import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { findCitySafetyFacilities } from "@project/services";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await currentUserId();
    return Response.json(await findCitySafetyFacilities());
  } catch (error) {
    console.error("safety-facilities-nearby-error", error);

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
