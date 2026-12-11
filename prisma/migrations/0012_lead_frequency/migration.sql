CREATE TYPE "Frequency" AS ENUM ('ONE_TIME', 'WEEKLY', 'BIWEEKLY', 'MONTHLY');
ALTER TABLE "Lead" ADD COLUMN "frequency" "Frequency";
