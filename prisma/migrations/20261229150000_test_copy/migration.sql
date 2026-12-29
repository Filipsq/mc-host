-- AlterTable
ALTER TABLE "Server" ADD COLUMN     "testCopyAt" TIMESTAMP(3),
ADD COLUMN     "testCopyOfId" TEXT,
ADD COLUMN     "testCopyUnfinished" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "Server_testCopyOfId_key" ON "Server"("testCopyOfId");

-- AddForeignKey
ALTER TABLE "Server" ADD CONSTRAINT "Server_testCopyOfId_fkey" FOREIGN KEY ("testCopyOfId") REFERENCES "Server"("id") ON DELETE SET NULL ON UPDATE CASCADE;
