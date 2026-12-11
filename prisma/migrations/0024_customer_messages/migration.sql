-- Texts and emails to existing customers (who are not leads).
ALTER TABLE "Customer" ADD COLUMN "smsConsent" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Customer" ADD COLUMN "smsOptOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Message" ADD COLUMN "customerId" TEXT;
CREATE INDEX "Message_customerId_createdAt_idx" ON "Message"("customerId", "createdAt");
ALTER TABLE "Message" ADD CONSTRAINT "Message_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
