CREATE TABLE "CallLeg" (
    "id" TEXT NOT NULL,
    "callId" TEXT,
    "ownerId" TEXT,
    "ownerName" TEXT,
    "direction" TEXT NOT NULL,
    "answered" BOOLEAN NOT NULL DEFAULT false,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "result" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "lineKey" TEXT NOT NULL,
    "lineName" TEXT,
    "customerNumber" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CallLeg_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CallLeg_startedAt_idx" ON "CallLeg"("startedAt");
CREATE INDEX "CallLeg_ownerId_startedAt_idx" ON "CallLeg"("ownerId", "startedAt");
CREATE INDEX "CallLeg_callId_idx" ON "CallLeg"("callId");

CREATE TABLE "PhoneLine" (
    "key" TEXT NOT NULL,
    "name" TEXT,
    "company" TEXT,
    "kind" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PhoneLine_pkey" PRIMARY KEY ("key")
);
