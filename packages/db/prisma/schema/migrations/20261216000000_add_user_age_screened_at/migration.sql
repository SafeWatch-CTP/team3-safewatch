-- docs/specs/auth/github-oauth.md
-- When the user answered the date-of-birth question 13 or older. No backfill:
-- null means never answered, which is true of every row that exists today, so
-- each existing account is asked once rather than assumed old enough.
ALTER TABLE "User" ADD COLUMN "ageScreenedAt" TIMESTAMP(3);
