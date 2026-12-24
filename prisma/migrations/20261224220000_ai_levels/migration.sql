-- Levels of the paid AI assistant (Standard, Pro, Max), top-ups of its limit, and what each request used up.
CREATE TYPE "AiLevel" AS ENUM ('STANDARD', 'PRO', 'MAX');

ALTER TABLE "Server" ADD COLUMN "aiLevel" "AiLevel" NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "Server" ADD COLUMN "aiCreditFull" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "Payment" ADD COLUMN "aiLevel" "AiLevel";
ALTER TABLE "Payment" ADD COLUMN "aiCreditUsd" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "AiMessage" ADD COLUMN "usedPercent" DOUBLE PRECISION;

-- Servers that already bought it: the bar goes on from one purchase's budget, or from what they have if it's more.
UPDATE "Server" SET "aiCreditFull" = GREATEST(1.25, "aiCreditUsd") WHERE "aiUntil" IS NOT NULL;
