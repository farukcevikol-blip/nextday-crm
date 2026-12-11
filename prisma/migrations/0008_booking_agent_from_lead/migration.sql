-- Bookings whose Launch27 "created by" matched no agent: credit the agent who handled the lead.
UPDATE "Booking" b SET "agentId" = l."agentId" FROM "Lead" l WHERE b."leadId" = l."id" AND b."agentId" IS NULL AND l."agentId" IS NOT NULL;
