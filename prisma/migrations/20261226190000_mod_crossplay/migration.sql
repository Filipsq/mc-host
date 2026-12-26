-- Crossplay now works on Fabric and NeoForge too. Mod servers that still carry it from
-- when they ran Paper start with it off: their containers were built without Geyser's
-- port, so the panel would show an address that doesn't answer. Their owners turn it on.
UPDATE "Server" SET "crossplay" = false WHERE "crossplay" AND "kind" IN ('fabric', 'neoforge');
