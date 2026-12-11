CREATE TABLE "ZoomPending" (
    "callId" TEXT NOT NULL,
    "calls" JSONB NOT NULL DEFAULT '[]',
    "recording" JSONB,
    "agentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "snippet" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ZoomPending_pkey" PRIMARY KEY ("callId")
);
CREATE INDEX "ZoomPending_status_createdAt_idx" ON "ZoomPending"("status", "createdAt");
