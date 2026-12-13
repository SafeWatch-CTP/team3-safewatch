-- Public notices without a reliable place remain visible in the feed but have
-- no map pin or nearby-location match.
ALTER TABLE "Incident" ALTER COLUMN "latitude" DROP NOT NULL;
ALTER TABLE "Incident" ALTER COLUMN "longitude" DROP NOT NULL;
