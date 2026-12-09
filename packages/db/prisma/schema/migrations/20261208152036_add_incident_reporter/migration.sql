-- docs/specs/incidents/self-report.md
-- Nullable by design: every NWS, 311 and DEMO_CAD row predates this column,
-- and ON DELETE SET NULL keeps a community report on the map after its
-- author's account is gone.
ALTER TABLE "Incident" ADD COLUMN IF NOT EXISTS "reporterId" TEXT;
CREATE INDEX IF NOT EXISTS "Incident_reporterId_idx" ON "Incident"("reporterId");

ALTER TABLE "Incident"
ADD CONSTRAINT "Incident_reporterId_fkey"
FOREIGN KEY ("reporterId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;