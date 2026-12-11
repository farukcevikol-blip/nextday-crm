ALTER TABLE "Booking" ADD COLUMN "rating" INTEGER, ADD COLUMN "ratingComment" TEXT, ADD COLUMN "ratedAt" TIMESTAMP(3), ADD COLUMN "cancelledAt" TIMESTAMP(3), ADD COLUMN "completedAt" TIMESTAMP(3);
UPDATE "Booking" SET "cancelledAt" = "updatedAt" WHERE "status" = 'CANCELLED';
UPDATE "Booking" SET "completedAt" = "updatedAt" WHERE "status" = 'COMPLETED';
