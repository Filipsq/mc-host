CREATE TABLE "MailCount" (
    "day" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MailCount_pkey" PRIMARY KEY ("day","kind")
);
