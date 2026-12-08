-- docs/specs/incidents/ai-incident-summary.md
ALTER TABLE "Incident"
  ADD COLUMN IF NOT EXISTS "aiSummary" TEXT,
  ADD COLUMN IF NOT EXISTS "aiSummaryAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "aiBrief" TEXT,
  ADD COLUMN IF NOT EXISTS "aiBriefAt" TIMESTAMP(3);
