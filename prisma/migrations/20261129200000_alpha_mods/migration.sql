-- Mods with only alpha builds, allowed per server once its owner agrees in the panel.
ALTER TABLE "Server" ADD COLUMN "alphaMods" BOOLEAN NOT NULL DEFAULT false;
