// Health check endpoint. Probes database and local facility-source readiness
// without making external provider requests.

import { prisma } from "@project/db";
import { safetyFacilitiesHealth } from "@project/services";

export const dynamic = "force-dynamic";

export async function GET() {
  const safetyFacilities = safetyFacilitiesHealth();
  try {
    await prisma.$queryRaw`SELECT 1`;
    const status = safetyFacilities.status === "error" ? 503 : 200;
    return Response.json(
      { status: "ok", db: "ok", safetyFacilities },
      { status }
    );
  } catch {
    return Response.json(
      { status: "ok", db: "error", safetyFacilities },
      { status: 503 }
    );
  }
}