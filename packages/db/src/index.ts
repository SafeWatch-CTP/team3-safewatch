// Re-exports the Prisma client and generated types.
// Apps and other packages import from @project/db, never from @prisma/client directly.
// The migration runner (applyMigrations) is available at @project/db/migrate.
export { prisma, LOCAL_DEV_URL } from "./client";
export {
  PrismaClient,
  IncidentStatus,
  IncidentSeverity,
  IncidentCategory,
  MarkAnswer,
  Relationship,
  AlertSeverity,
  AlertLifecycleStatus,
  TargetAudience,
  DeliveryChannel,
  DeliveryStatus,
  GeoCleanupKind,
} from "./generated/prisma";
export type { Incident } from "./generated/prisma";
