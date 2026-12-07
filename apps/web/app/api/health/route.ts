// Health check endpoint. Probes database readiness and the local configuration
// of the facility and address-lookup sources, without making external
// provider requests.

import { prisma } from "@project/db";
import { geocoderHealth, safetyFacilitiesHealth } from "@project/services";

export const dynamic = "force-dynamic";

export async function GET() {
  const safetyFacilities = safetyFacilitiesHealth();
  const geocoder = geocoderHealth();
  const providersOk = safetyFacilities.status !== "error" && geocoder.status !== "error";
  try {
    await prisma.$queryRaw`SELECT 1`;
    return Response.json(
      { status: "ok", db: "ok", safetyFacilities, geocoder },
      { status: providersOk ? 200 : 503 }
    );
  } catch {
    return Response.json(
      { status: "ok", db: "error", safetyFacilities, geocoder },
      { status: 503 }
    );
  }
}
