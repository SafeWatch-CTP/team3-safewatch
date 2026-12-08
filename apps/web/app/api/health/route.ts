// Health check endpoint. Probes database readiness and the local configuration
// of the facility, address-lookup and Web Push seams, without making external
// provider requests.

import { prisma } from "@project/db";
import { geocoderHealth, safetyFacilitiesHealth, webPushHealth } from "@project/services";

export const dynamic = "force-dynamic";

export async function GET() {
  const safetyFacilities = safetyFacilitiesHealth();
  const geocoder = geocoderHealth();
  const push = webPushHealth();
  const providersOk =
    safetyFacilities.status !== "error" && geocoder.status !== "error" && push.status !== "error";
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json(
      { status: "ok", db: "ok", safetyFacilities, geocoder, push },
      { status: providersOk ? 200 : 503 }
    );
  } catch {
    return Response.json(
      { status: "ok", db: "error", safetyFacilities, geocoder, push },
      { status: 503 }
    );
  }
}
