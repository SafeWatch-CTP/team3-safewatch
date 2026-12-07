/**
 * ADDRESS LOOKUP ROUTE
 * Endpoint: /api/v1/geocode
 *
 * GET /api/v1/geocode?q=<text>&lat=<lat>&lon=<lon>
 *  - Serves both the address field's suggestions and "Find".
 *  - Signed-in users only; nothing is looked up for a signed-out call.
 *  - Checked against geocodeQuerySchema: q trimmed, 3–200 characters;
 *    lat/lon optional, together, an area to bias results toward.
 *  - Returns 200 with { source, results }: up to 5 { label, latitude,
 *    longitude }, best first, empty when nothing matches. Saving is a
 *    separate PUT /api/v1/location.
 *
 * Spec: docs/specs/location/user-location.md
 */

import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { geocodeQuerySchema } from "@project/domain";
import { searchAddresses } from "@project/services";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await currentUserId();

    const params = new URL(request.url).searchParams;
    const parsed = geocodeQuerySchema.safeParse({
      q: params.get("q") ?? undefined,
      lat: params.get("lat") ?? undefined,
      lon: params.get("lon") ?? undefined,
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

    const { q, lat, lon } = parsed.data;
    const near = lat !== undefined && lon !== undefined ? { latitude: lat, longitude: lon } : undefined;
    return Response.json(await searchAddresses(q, near));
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
