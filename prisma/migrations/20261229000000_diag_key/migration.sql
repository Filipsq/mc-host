-- CreateTable
CREATE TABLE "DiagKey" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "DiagKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiagCall" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "path" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "ms" INTEGER NOT NULL,
    "ip" TEXT NOT NULL,

    CONSTRAINT "DiagCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DiagCall_at_idx" ON "DiagCall"("at");
