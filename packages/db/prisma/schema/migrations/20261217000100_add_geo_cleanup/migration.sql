-- Redis geo removals that have to happen, recorded in the transaction that
-- deletes what they point at and retried by the worker until Redis accepts
-- them: docs/specs/auth/github-oauth.md. A new table only, so expand-only.

-- CreateEnum
CREATE TYPE "GeoCleanupKind" AS ENUM ('USER_LOCATION', 'INCIDENT');

-- CreateTable
CREATE TABLE "GeoCleanup" (
    "id" TEXT NOT NULL,
    "kind" "GeoCleanupKind" NOT NULL,
    "member" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GeoCleanup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GeoCleanup_createdAt_idx" ON "GeoCleanup"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GeoCleanup_kind_member_key" ON "GeoCleanup"("kind", "member");
