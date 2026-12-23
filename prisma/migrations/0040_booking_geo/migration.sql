-- Map view: where each booking is (looked up from its address once).
ALTER TABLE "Booking" ADD COLUMN "lat" DOUBLE PRECISION;
ALTER TABLE "Booking" ADD COLUMN "lng" DOUBLE PRECISION;
ALTER TABLE "Booking" ADD COLUMN "geocodedAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN "geocodedFor" TEXT;
