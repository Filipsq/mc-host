import type { Root, Tag } from "@/lib/nbt";

// The seed of a Java world, read from its level.dat: Data.WorldGenSettings.seed since 1.16,
// Data.RandomSeed before. Null when the file has neither.

const child = (tag: Tag | undefined, name: string): Tag | undefined =>
  tag?.t === 10 ? tag.v.find(([k]) => k === name)?.[1] : undefined;

export function seedFromLevelDat(root: Root): string | null {
  const data = child(root.tag, "Data");
  const seed = child(child(data, "WorldGenSettings"), "seed") ?? child(data, "RandomSeed");
  return seed?.t === 4 ? seed.v.toString() : null;
}

/** Chunkbase's seed map for this seed; the visitor picks the version there. */
export const seedMapUrl = (seed: string) => `https://www.chunkbase.com/apps/seed-map#seed=${encodeURIComponent(seed)}`;
