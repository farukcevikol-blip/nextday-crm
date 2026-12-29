-- A customer whose last cleaning was over 12 months ago is a lead again: the next Launch27 read
-- checks the leads that were marked existing automatically since "start Leads fresh" once more.
UPDATE "Lead" SET "existingCheckedAt" = NULL
WHERE "createdAt" >= '2026-12-23 23:19:00' AND "status" = 'EXISTING_CUSTOMER' AND "source" = 'EXISTING' AND "statusBeforeExisting" IS NOT NULL;
