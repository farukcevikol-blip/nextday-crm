-- Zoom account call log (one row per call, incl. calls that hung up in the phone menu) for the Reports page.
CREATE TABLE "ZoomCall" (
    "id" TEXT NOT NULL,
    "callId" TEXT,
    "direction" TEXT NOT NULL,
    "lineKey" TEXT NOT NULL,
    "result" TEXT,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ZoomCall_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ZoomCall_startedAt_idx" ON "ZoomCall"("startedAt");
