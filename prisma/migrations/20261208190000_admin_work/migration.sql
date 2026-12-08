-- Until when an admin is working on the server; its owner sees a "please wait" window meanwhile.
ALTER TABLE "Server" ADD COLUMN "adminWorkUntil" TIMESTAMP(3);
