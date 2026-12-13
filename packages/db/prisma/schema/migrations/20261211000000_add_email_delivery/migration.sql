-- docs/specs/alerts/sos-email.md
-- SOS reaches emergency contacts by email (docs/adr/0020-sos-email-provider.md),
-- so a log needs a channel for it. SENDING is the claim: a dispatch round moves
-- a log PENDING -> SENDING with a conditional update, and only a claimed log is 
-- ever sent, so an at-least-once queue delivery cannot email a contact twice.
ALTER TYPE "DeliveryChannel" ADD VALUE 'EMAIL';

ALTER TYPE "DeliveryStatus" ADD VALUE 'SENDING' BEFORE 'SENT';