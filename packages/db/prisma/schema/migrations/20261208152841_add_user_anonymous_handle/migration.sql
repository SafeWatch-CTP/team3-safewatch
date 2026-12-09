-- docs/specs/incidents/self-report.md
-- A stable pseudonym shown on a community report when the author has no name.
-- Assigned by a column default, not application code: PrismaAdapter creates
-- User rows on GitHub sign-in, so none of our own code runs at insert time.
CREATE SEQUENCE IF NOT EXISTS "anonymous_handle_seq";

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "anonymousHandle" TEXT;

-- Backfill before NOT NULL: existing rows predate the column, and the default
-- below only fires for future inserts. This order is what makes NOT NULL safe.
UPDATE "User"
   SET "anonymousHandle" = 'AnonymousUser' || nextval('anonymous_handle_seq')
 WHERE "anonymousHandle" IS NULL;

ALTER TABLE "User"
  ALTER COLUMN "anonymousHandle" SET DEFAULT 'AnonymousUser' || nextval('anonymous_handle_seq');

ALTER TABLE "User" ALTER COLUMN "anonymousHandle" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "User_anonymousHandle_key" ON "User"("anonymousHandle");
