ALTER TABLE "Server" ADD COLUMN "startToken" TEXT;
CREATE UNIQUE INDEX "Server_startToken_key" ON "Server"("startToken");
