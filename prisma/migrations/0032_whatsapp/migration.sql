CREATE TABLE "WhatsAppStaff" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "canCharge" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WhatsAppStaff_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppStaff_phone_key" ON "WhatsAppStaff"("phone");

CREATE TABLE "WhatsAppMessage" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "waMessageId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppMessage_waMessageId_key" ON "WhatsAppMessage"("waMessageId");
CREATE INDEX "WhatsAppMessage_createdAt_idx" ON "WhatsAppMessage"("createdAt");

CREATE TABLE "WhatsAppPending" (
    "phone" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "bookingIds" TEXT[],
    "minutes" INTEGER,
    "amount" DOUBLE PRECISION,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WhatsAppPending_pkey" PRIMARY KEY ("phone")
);

ALTER TABLE "Booking" ADD COLUMN "stripePaymentId" TEXT,
ADD COLUMN "stripeAmount" DECIMAL(10,2),
ADD COLUMN "stripePaidAt" TIMESTAMP(3),
ADD COLUMN "stripePaidBy" TEXT;
