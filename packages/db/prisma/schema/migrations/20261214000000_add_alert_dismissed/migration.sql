-- An alert a user has cleared out of their feed. Null means it is still
-- there, read or not, so every row that exists today keeps its meaning.
ALTER TABLE "AlertLog" ADD COLUMN "dismissedAt" TIMESTAMP(3);

-- How far this recipient was from the incident when the alert was raised.
-- Per recipient, because one incident reaches several people at several
-- distances. Null for an SOS and for every row written before this column.
ALTER TABLE "AlertLog" ADD COLUMN "distanceMeters" INTEGER;

CREATE INDEX "AlertLog_userId_dismissedAt_idx" ON "AlertLog"("userId", "dismissedAt");
