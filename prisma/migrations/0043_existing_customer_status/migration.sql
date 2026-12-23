-- Leads that turn out to be existing Launch27 customers (not new leads).
ALTER TYPE "LeadStatus" ADD VALUE IF NOT EXISTS 'EXISTING_CUSTOMER';
ALTER TABLE "Lead" ADD COLUMN "existingCheckedAt" TIMESTAMP(3);
