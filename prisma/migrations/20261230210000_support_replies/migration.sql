-- The Help chat (src/lib/support.ts): answers to a message and emoji reactions.
-- AlterTable
ALTER TABLE "SupportMessage" ADD COLUMN     "replyToId" TEXT,
ADD COLUMN     "staffReaction" TEXT,
ADD COLUMN     "touchedAt" TIMESTAMP(3),
ADD COLUMN     "userReaction" TEXT;

-- CreateIndex
CREATE INDEX "SupportMessage_chatId_touchedAt_idx" ON "SupportMessage"("chatId", "touchedAt");

-- CreateIndex
CREATE INDEX "SupportMessage_replyToId_idx" ON "SupportMessage"("replyToId");

-- AddForeignKey
ALTER TABLE "SupportMessage" ADD CONSTRAINT "SupportMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "SupportMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;
