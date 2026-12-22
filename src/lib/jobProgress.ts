// How far a long change to a server has got (src/lib/serverJob.ts), as the
// percentage its window shows. Only the backup reports real progress (how much
// of it is written); other steps creep forward and wait short of their end.

export type JobStep = "backup" | "restore" | "files" | "rebuild";

/** How much of the bar each step takes, next to the others of the same change. */
const WEIGHT: Record<JobStep, number> = { backup: 70, restore: 70, files: 8, rebuild: 22 };
/** About how long the steps without a size take, in seconds. */
const USUAL_S = { files: 10, rebuild: 45 };

/** What tar and gzip pack and unpack on one core, in MB a second (measured 24 MB/s packing data that doesn't shrink, like a Minecraft world). */
const PACK_MB_S = 24;
const UNPACK_MB_S = 80;

/** About how many minutes a backup of `diskMb` of files takes, rounded up. */
export const backupMinutes = (diskMb: number) => Math.max(1, Math.ceil(diskMb / PACK_MB_S / 60));

export type JobPlace = {
  steps: JobStep[];
  step: number; // which of them runs now
  stepSeconds: number; // for how long
  diskMb?: number; // what the server's files take
  /** The backup being written: its size so far and what it should come to. */
  written?: { bytes: number; of: number };
};

/** The whole change's percentage (never 100: that's when it's done) and the minutes left, when they can be told. */
export function jobProgress({ steps, step, stepSeconds, diskMb, written }: JobPlace): { percent: number; minutesLeft?: number } {
  const now = steps[step];
  const packs = now === "backup" || now === "restore";
  const usual = packs ? Math.max(10, (diskMb ?? 2048) / (now === "backup" ? PACK_MB_S : UNPACK_MB_S)) : USUAL_S[now];
  const real = written && written.of > 0 && written.bytes > 0 ? Math.min(0.98, written.bytes / written.of) : null;
  const share = real ?? Math.min(0.95, 1 - Math.exp((-2 * stepSeconds) / usual));
  const total = steps.reduce((sum, s) => sum + WEIGHT[s], 0);
  const before = steps.slice(0, step).reduce((sum, s) => sum + WEIGHT[s], 0);
  const percent = Math.min(99, Math.floor(((before + share * WEIGHT[now]) / total) * 100));

  if (!packs) return { percent };
  // The backup's own pace once it's been going for a moment, the usual pace until then.
  const left = real && stepSeconds > 10 ? (stepSeconds / real) * (1 - real) : diskMb ? Math.max(0, usual - stepSeconds) : null;
  return { percent, ...(left !== null && { minutesLeft: Math.max(1, Math.ceil(left / 60)) }) };
}
