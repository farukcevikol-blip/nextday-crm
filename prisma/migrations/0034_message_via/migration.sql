-- Texts copied from Zoom Phone into the lead/customer conversation.
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "via" TEXT;
ALTER TABLE "Message" ADD COLUMN IF NOT EXISTS "senderName" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Message_providerId_via_key" ON "Message"("providerId", "via");
