CREATE TABLE "DiscordLink" (
    "guildId" TEXT NOT NULL,
    "startToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscordLink_pkey" PRIMARY KEY ("guildId")
);
