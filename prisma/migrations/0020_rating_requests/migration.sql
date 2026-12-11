ALTER TABLE "Booking" ADD COLUMN "ratingToken" TEXT, ADD COLUMN "ratingRequestedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "Booking_ratingToken_key" ON "Booking"("ratingToken");
ALTER TABLE "Message" ALTER COLUMN "leadId" DROP NOT NULL;
ALTER TABLE "Message" ADD COLUMN "bookingId" TEXT;
ALTER TABLE "Message" ADD CONSTRAINT "Message_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
