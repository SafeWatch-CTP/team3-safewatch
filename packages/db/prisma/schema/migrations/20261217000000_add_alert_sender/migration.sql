-- An SOS records who sent it. Until now only its delivery logs tied it to the
-- sender, through the contacts they went to, and those logs are deleted with
-- the contact: docs/specs/alerts/trigger-sos.md. Expand-only: the previous
-- revision keeps writing SOS alerts with no sender while this one deploys.

-- AlterTable
ALTER TABLE "Alert" ADD COLUMN     "senderId" TEXT;

-- CreateIndex
CREATE INDEX "Alert_senderId_idx" ON "Alert"("senderId");

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill every SOS that still has a delivery log to a contact. An SOS whose
-- contacts were all deleted has no trace of its sender left and stays null.
UPDATE "Alert" AS a
SET "senderId" = c."userId"
FROM "AlertLog" AS l
JOIN "EmergencyContact" AS c ON c."id" = l."emergencyContactId"
WHERE l."alertId" = a."id"
  AND a."audience" = 'EMERGENCY_CONTACTS'
  AND a."senderId" IS NULL;
