-- Leads start fresh from this moment (owner's request, Dec 23, 2026, 6:19 PM New York).
-- Nothing is deleted: older leads are only hidden, see src/lib/leadReset.ts.
CREATE TABLE "LeadReset" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "since" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "LeadReset_pkey" PRIMARY KEY ("id")
);
INSERT INTO "LeadReset" ("id", "since") VALUES ('default', '2026-12-23 23:19:59');
ALTER TABLE "Lead" ADD COLUMN "firstCreatedAt" TIMESTAMP(3);
