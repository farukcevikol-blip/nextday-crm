-- Leads that already got a quote or a booking become customers (like Launch27).
INSERT INTO "Customer" ("id", "name", "email", "phone", "source", "leadId", "createdAt", "updatedAt")
SELECT 'cust_' || l."id", l."name", l."email", l."phone", 'crm', l."id", l."createdAt", CURRENT_TIMESTAMP
FROM "Lead" l
WHERE (EXISTS (SELECT 1 FROM "Quote" q WHERE q."leadId" = l."id") OR EXISTS (SELECT 1 FROM "Booking" b WHERE b."leadId" = l."id"))
  AND NOT EXISTS (SELECT 1 FROM "Customer" c WHERE c."leadId" = l."id");

UPDATE "Booking" b SET "customerId" = c."id"
FROM "Customer" c
WHERE b."customerId" IS NULL AND b."leadId" = c."leadId";

UPDATE "Customer" c SET "address" = b."address", "city" = b."city", "state" = b."state", "zip" = b."zip"
FROM "Booking" b
WHERE b."customerId" = c."id" AND c."address" IS NULL AND b."address" IS NOT NULL;
