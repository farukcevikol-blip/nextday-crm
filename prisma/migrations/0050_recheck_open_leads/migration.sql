-- The existing-customer rule changed (a booking 2 hours before the lead, was 1 day): the next
-- Launch27 read checks the open leads since "start Leads fresh" once more.
UPDATE "Lead" SET "existingCheckedAt" = NULL
WHERE "createdAt" >= '2026-12-23 23:19:00' AND "status" IN ('NEW', 'QUOTED', 'FOLLOW_UP', 'FOLLOW_UP_1', 'FOLLOW_UP_2', 'FOLLOW_UP_3', 'NURTURE', 'LOST');
