/**
 * ADDRESS LOOKUP ROUTE
 * Endpoint: /api/v1/geocode
 *
 * GET /api/v1/geocode?q=<address>
 *  - Signed-in users only; nothing is looked up for a signed-out call.
 *  - q is checked against geocodeQuerySchema (trimmed, 3–200 characters).
 *  - Returns 200 with { source, label, latitude, longitude }, or 404 when
 *    nothing matches. Saving is a separate PUT /api/v1/location.
 *
 * Spec: docs/specs/location/user-location.md
 */

import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { geocodeQuerySchema } from "@project/domain";
import { geocodeAddress, getGeocoderSource } from "@project/services";

export const dynamic = "force-dynamic";

const SAMPLE_HINT =
  "This demo lookup only knows a few NYC places, such as “Empire State Building”.";

export async function GET(request: Request) {
  try {
    await currentUserId();

    const parsed = geocodeQuerySchema.safeParse({
      q: new URL(request.url).searchParams.get("q") ?? undefined,
    });
    if (!parsed.success) {
      return Response.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: parsed.error.issues[0]?.message ?? "Enter an address.",
          },
        },
        { status: 400 }
      );
    }

    const match = await geocodeAddress(parsed.data.q);
    if (!match) {
      // Without the hint, a real address missing from the local fixture
      // looks like a broken lookup.
      const message =
        getGeocoderSource() === "sample"
          ? `No match for that address. ${SAMPLE_HINT}`
          : "No match for that address.";
      return Response.json({ error: { code: "NOT_FOUND", message } }, { status: 404 });
    }
    return Response.json(match);
  } catch (error) {
    console.error("geocode-error", error);

    if (error instanceof AuthenticationRequiredError) {
      return Response.json(
        { error: { code: "UNAUTHORIZED", message: "Authentication is required." } },
        { status: 401 }
      );
    }

    return Response.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: "Address lookup isn't available right now. Tap the map or enter coordinates instead.",
        },
      },
      { status: 500 }
    );
  }
}
