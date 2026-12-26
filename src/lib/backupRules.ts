/** A server's backups together may take this many times its plan's disk (backupBudget in agent/backup.go). */
export const BACKUP_BUDGET = 3;

type Sized = { name: string; size: number; kept?: boolean };

/**
 * Whether the backup `name` is still there after one more is made, as the
 * agent drops the oldest (backupsToDrop in agent/keptbackup.go); the one the owner protected always is. `next` is the most
 * the new one may take. `list` is newest first.
 */
export function survivesNewBackup(list: Sized[], name: string, keep: number, diskGb: number, next: number) {
  const kept = keep >= 2 ? list.find((b) => b.kept) : undefined;
  if (kept?.name === name) return true;
  const others = list.filter((b) => b !== kept);
  const i = others.findIndex((b) => b.name === name);
  if (i < 0 || i + 1 >= keep - (kept ? 1 : 0)) return false;
  const together = others.slice(0, i + 1).reduce((sum, b) => sum + b.size, next + (kept?.size ?? 0));
  return together <= BACKUP_BUDGET * diskGb * 1024 ** 3;
}

/** The most a new backup may take: the server's files unpacked, or a quarter over the last one when their size isn't known. */
export const nextBackupBytes = (list: Sized[], diskMb?: number) => (diskMb ? diskMb * 1024 ** 2 : (list[0]?.size ?? 0) * 1.25);
