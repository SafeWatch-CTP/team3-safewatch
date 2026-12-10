-- docs/specs/incidents/still-there.md
-- One row per user per resident report: that user's current Still there /
-- Not there answer. No coordinates: the position is checked and dropped.
CREATE TYPE "MarkAnswer" AS ENUM ('STILL_THERE', 'NOT_THERE');

ALTER TABLE "Incident" ADD COLUMN "lastConfirmedAt" TIMESTAMP(3);

CREATE TABLE "IncidentMark" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "answer" "MarkAnswer" NOT NULL,
  "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "IncidentMark_pkey" PRIMARY KEY ("id")
);

-- The unique key is what makes "one answer per user" hold under concurrent
-- requests, not a check in code.
CREATE UNIQUE INDEX "IncidentMark_incidentId_userId_key" ON "IncidentMark"("incidentId", "userId");
CREATE INDEX "IncidentMark_incidentId_answer_answeredAt_idx" ON "IncidentMark"("incidentId", "answer", "answeredAt");
CREATE INDEX "IncidentMark_userId_idx" ON "IncidentMark"("userId");

ALTER TABLE "IncidentMark"
  ADD CONSTRAINT "IncidentMark_incidentId_fkey"
  FOREIGN KEY ("incidentId") REFERENCES "Incident"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IncidentMark"
  ADD CONSTRAINT "IncidentMark_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- Resident reports filed before expiry existed get the same two hours from
-- when they were filed, so the worker's first pass expires any older ones.
UPDATE "Incident"
SET "ttlExpiresAt" = "createdAt" + INTERVAL '2 hours'
WHERE "source" = 'USER_REPORT' AND "ttlExpiresAt" IS NULL;
