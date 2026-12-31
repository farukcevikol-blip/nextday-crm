-- Agent picked by hand on the Leads page: later calls do not change it.
ALTER TABLE "Lead" ADD COLUMN "agentLocked" BOOLEAN NOT NULL DEFAULT false;
