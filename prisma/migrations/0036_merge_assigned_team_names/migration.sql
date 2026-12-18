-- Launch27 sent team names as "Assigned team(s): Glenda", which created duplicate teams.
-- Move their bookings to the real team (same name without the prefix), then remove the duplicates.
-- A duplicate with no real team is renamed instead.
CREATE TEMP TABLE "_teamfix" AS
SELECT dup."id" AS dup_id, real."id" AS real_id,
       btrim(regexp_replace(dup."name", '^\s*assigned\s+teams?(\s*\(s\))?\s*:\s*', '', 'i')) AS clean
FROM "Team" dup
LEFT JOIN "Team" real
  ON lower(btrim(real."name")) = lower(btrim(regexp_replace(dup."name", '^\s*assigned\s+teams?(\s*\(s\))?\s*:\s*', '', 'i')))
 AND real."id" <> dup."id"
 AND real."name" !~* '^\s*assigned\s+team'
WHERE dup."name" ~* '^\s*assigned\s+team';

UPDATE "Booking" b SET "teamId" = f.real_id FROM "_teamfix" f WHERE f.real_id IS NOT NULL AND b."teamId" = f.dup_id;
UPDATE "Booking" b SET "requestedTeamId" = f.real_id FROM "_teamfix" f WHERE f.real_id IS NOT NULL AND b."requestedTeamId" = f.dup_id;
UPDATE "TeamMember" m SET "teamId" = f.real_id FROM "_teamfix" f WHERE f.real_id IS NOT NULL AND m."teamId" = f.dup_id;
DELETE FROM "Team" t USING "_teamfix" f WHERE f.real_id IS NOT NULL AND t."id" = f.dup_id;

-- No real team yet: keep the first duplicate per clean name (renamed), merge the others into it.
CREATE TEMP TABLE "_teamkeep" AS
SELECT DISTINCT ON (lower(clean)) dup_id AS keep_id, clean FROM "_teamfix" WHERE real_id IS NULL AND clean <> '' ORDER BY lower(clean), dup_id;
UPDATE "Booking" b SET "teamId" = k.keep_id FROM "_teamfix" f JOIN "_teamkeep" k ON lower(k.clean) = lower(f.clean) WHERE f.real_id IS NULL AND b."teamId" = f.dup_id AND f.dup_id <> k.keep_id;
UPDATE "Booking" b SET "requestedTeamId" = k.keep_id FROM "_teamfix" f JOIN "_teamkeep" k ON lower(k.clean) = lower(f.clean) WHERE f.real_id IS NULL AND b."requestedTeamId" = f.dup_id AND f.dup_id <> k.keep_id;
DELETE FROM "Team" t USING "_teamfix" f JOIN "_teamkeep" k ON lower(k.clean) = lower(f.clean) WHERE f.real_id IS NULL AND t."id" = f.dup_id AND f.dup_id <> k.keep_id;
UPDATE "Team" t SET "name" = k.clean FROM "_teamkeep" k WHERE t."id" = k.keep_id;

DROP TABLE "_teamfix";
DROP TABLE "_teamkeep";
