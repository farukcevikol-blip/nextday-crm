CREATE TABLE "SmsLog" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT,
    "ownerName" TEXT,
    "lineKey" TEXT NOT NULL,
    "customerNumber" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SmsLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SmsLog_sentAt_idx" ON "SmsLog"("sentAt");

ALTER TABLE "CallLeg" ADD COLUMN "ownerExt" TEXT;
