-- Remove card details staff typed into Launch27 notes from logged webhook payloads.
UPDATE "WebhookEvent" SET "body" = "body" - 'customer_notes' WHERE "body" ? 'customer_notes';
UPDATE "WebhookEvent"
SET "body" = regexp_replace("body"::text, '([0-9]([ -]?[0-9]){12,18})', '[card removed]', 'g')::jsonb
WHERE "body"::text ~ '[0-9]([ -]?[0-9]){12,18}';
