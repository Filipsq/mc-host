-- The paid AI assistant on a server: paid until when, its budget left, its chat, and what each payment bought.
ALTER TABLE "Server" ADD COLUMN "aiUntil" TIMESTAMP(3);
ALTER TABLE "Server" ADD COLUMN "aiCreditUsd" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN "aiDays" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AiUsage" ADD COLUMN "serverId" TEXT;

CREATE TABLE "AiMessage" (
    "id" TEXT NOT NULL,
    "serverId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "steps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiMessage_serverId_createdAt_idx" ON "AiMessage"("serverId", "createdAt");

ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_serverId_fkey" FOREIGN KEY ("serverId") REFERENCES "Server"("id") ON DELETE CASCADE ON UPDATE CASCADE;
