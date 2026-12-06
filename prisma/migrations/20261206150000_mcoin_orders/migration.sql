-- Mcoins for the mchosting.pl network bought on /mcoiny (src/lib/mcoins.ts).
CREATE TABLE "McoinOrder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "nick" TEXT NOT NULL,
    "mcoins" INTEGER NOT NULL,
    "paymentId" TEXT,
    "paidAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "McoinOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "McoinOrder_paymentId_key" ON "McoinOrder"("paymentId");
CREATE INDEX "McoinOrder_userId_idx" ON "McoinOrder"("userId");
CREATE INDEX "McoinOrder_nick_idx" ON "McoinOrder"("nick");

ALTER TABLE "McoinOrder" ADD CONSTRAINT "McoinOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "McoinOrder" ADD CONSTRAINT "McoinOrder_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
