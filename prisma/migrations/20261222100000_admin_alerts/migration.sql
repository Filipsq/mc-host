-- CreateTable
CREATE TABLE "AdminAlert" (
    "key" TEXT NOT NULL,
    "since" TIMESTAMP(3) NOT NULL,
    "notifiedAt" TIMESTAMP(3),

    CONSTRAINT "AdminAlert_pkey" PRIMARY KEY ("key")
);
