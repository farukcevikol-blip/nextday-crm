-- AlterTable
ALTER TABLE "Call" ADD COLUMN     "answered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "callId" TEXT;

-- CreateIndex
CREATE INDEX "Call_callId_idx" ON "Call"("callId");

