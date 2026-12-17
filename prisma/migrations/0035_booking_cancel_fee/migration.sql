-- Fee charged when a booking is cancelled late ("Cancel Booking with $100.00 Fee")
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "cancelFee" DECIMAL(10,2);
