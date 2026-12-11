-- QuickBooks Online: connection, customer link, invoice per booking.
ALTER TABLE "Customer" ADD COLUMN "qbCustomerId" TEXT;
ALTER TABLE "Booking" ADD COLUMN "qbInvoiceId" TEXT;
ALTER TABLE "Booking" ADD COLUMN "qbInvoiceNumber" TEXT;
ALTER TABLE "Booking" ADD COLUMN "qbInvoiceLink" TEXT;
ALTER TABLE "Booking" ADD COLUMN "qbInvoiceTotal" DECIMAL(10,2);
ALTER TABLE "Booking" ADD COLUMN "qbInvoiceBalance" DECIMAL(10,2);
ALTER TABLE "Booking" ADD COLUMN "qbInvoiceSentAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN "qbPaidAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN "qbCheckedAt" TIMESTAMP(3);
CREATE TABLE "QuickBooksConnection" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "realmId" TEXT NOT NULL,
    "companyName" TEXT,
    "accessToken" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "accessExpiresAt" TIMESTAMP(3) NOT NULL,
    "refreshExpiresAt" TIMESTAMP(3) NOT NULL,
    "itemId" TEXT,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "QuickBooksConnection_pkey" PRIMARY KEY ("id")
);
