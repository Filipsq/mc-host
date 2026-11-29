-- Linked servers on Paper (src/lib/links.ts): /serwer, /lobby and AuthMe logins that carry over.
ALTER TABLE "Server" ADD COLUMN "linkPeers" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Server" ADD COLUMN "linkLobby" TEXT;
