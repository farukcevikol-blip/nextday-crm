CREATE TABLE "JoinLink" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JoinLink_pkey" PRIMARY KEY ("id")
);
