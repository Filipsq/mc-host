ALTER TABLE "Server" ADD COLUMN "chipInToken" TEXT;
CREATE UNIQUE INDEX "Server_chipInToken_key" ON "Server"("chipInToken");
CREATE TABLE "ChipIn" (
    "id" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'pl',
    "amount" INTEGER NOT NULL,
    "paymentId" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ChipIn_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ChipIn_paymentId_key" ON "ChipIn"("paymentId");
CREATE INDEX "ChipIn_serverId_paidAt_idx" ON "ChipIn"("serverId", "paidAt");
ALTER TABLE "ChipIn" ADD CONSTRAINT "ChipIn_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ChipIn" ADD CONSTRAINT "ChipIn_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
