ALTER TABLE "Lead" ADD COLUMN "promoOptOut" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Message" ADD COLUMN "promotionId" TEXT;

CREATE TABLE "Promotion" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "Promotion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Message_promotionId_idx" ON "Message"("promotionId");
ALTER TABLE "Message" ADD CONSTRAINT "Message_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "Promotion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
