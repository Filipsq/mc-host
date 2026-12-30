-- The players' chat (src/lib/lobby.ts): answers to a message, emoji reactions, and tagged people.
-- AlterTable
ALTER TABLE "LobbyMessage" ADD COLUMN     "replyToId" TEXT,
ADD COLUMN     "touchedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "LobbyReaction" (
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LobbyReaction_pkey" PRIMARY KEY ("messageId","userId")
);

-- CreateTable
CREATE TABLE "LobbyPing" (
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT,
    "seenAt" TIMESTAMP(3),

    CONSTRAINT "LobbyPing_pkey" PRIMARY KEY ("messageId","userId")
);

-- CreateIndex
CREATE INDEX "LobbyReaction_userId_idx" ON "LobbyReaction"("userId");

-- CreateIndex
CREATE INDEX "LobbyPing_userId_seenAt_idx" ON "LobbyPing"("userId", "seenAt");

-- CreateIndex
CREATE INDEX "LobbyMessage_touchedAt_idx" ON "LobbyMessage"("touchedAt");

-- CreateIndex
CREATE INDEX "LobbyMessage_replyToId_idx" ON "LobbyMessage"("replyToId");

-- AddForeignKey
ALTER TABLE "LobbyMessage" ADD CONSTRAINT "LobbyMessage_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "LobbyMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LobbyReaction" ADD CONSTRAINT "LobbyReaction_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "LobbyMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LobbyReaction" ADD CONSTRAINT "LobbyReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LobbyPing" ADD CONSTRAINT "LobbyPing_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "LobbyMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LobbyPing" ADD CONSTRAINT "LobbyPing_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

