-- A CurseForge pack's official server pack, for the mods its authors let others download only on CurseForge.
ALTER TABLE "Server" ADD COLUMN "modpackServerPack" TEXT;
ALTER TABLE "Server" ADD COLUMN "modpackHandFiles" TEXT[] DEFAULT ARRAY[]::TEXT[];
