-- CreateTable
CREATE TABLE "Recording" (
    "id" TEXT NOT NULL,
    "zoomRecordingId" TEXT NOT NULL,
    "zoomCallId" TEXT,
    "direction" TEXT,
    "customerNumber" TEXT,
    "ownerName" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "downloadUrl" TEXT NOT NULL,
    "agentId" TEXT,
    "leadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Recording_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Recording_zoomRecordingId_key" ON "Recording"("zoomRecordingId");

-- CreateIndex
CREATE INDEX "Recording_leadId_idx" ON "Recording"("leadId");

-- CreateIndex
CREATE INDEX "Recording_startedAt_idx" ON "Recording"("startedAt");

-- AddForeignKey
ALTER TABLE "Recording" ADD CONSTRAINT "Recording_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recording" ADD CONSTRAINT "Recording_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

