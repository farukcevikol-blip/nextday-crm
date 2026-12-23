CREATE TABLE "PortalRequest" (
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "service" TEXT,
    "preferred" TEXT,
    "name" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "details" TEXT,
    "handledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PortalRequest_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PortalRequest_leadId_idx" ON "PortalRequest"("leadId");
CREATE INDEX "PortalRequest_createdAt_idx" ON "PortalRequest"("createdAt");
ALTER TABLE "PortalRequest" ADD CONSTRAINT "PortalRequest_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
