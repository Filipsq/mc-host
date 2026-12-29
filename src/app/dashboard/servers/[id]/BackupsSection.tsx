import Link from "next/link";
import type { Server } from "@prisma/client";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { getLiveDetailsOnce } from "@/lib/servers";
import { getServerState, listBackups, type Backup } from "@/lib/agent";
import { backupsFor, diskGbFor } from "@/lib/addons";
import { BACKUP_BUDGET, nextBackupBytes, survivesNewBackup } from "@/lib/backupRules";
import { diskLimitMb, formatMb } from "@/lib/disk";
import PanelTitle from "./PanelTitle";
import Backups, { type BackupRow } from "./Backups";

/** A server's backups: the Kopie zapasowe page, and the bottom of the classic overview. */
export default async function BackupsSection({ server }: { server: Pick<Server, "id" | "status" | "plan" | "addons"> }) {
  const keep = backupsFor(server);
  const [all, { locale }, { live }, backups, state] = await Promise.all([
    getMessages(),
    getPreferences(),
    getLiveDetailsOnce(server.id, server.status),
    keep > 0 ? listBackups(server.id).catch(() => null) : null,
    keep > 0 ? getServerState(server.id).catch(() => null) : null,
  ]);
  const t = all.server;
  return (
    <section className="stack">
      <PanelTitle page="backups">{t.backups.title}</PanelTitle>
      <div className="card stack">
        {keep === 0 ? (
          <div className="row">
            <span className="muted">{t.backups.freeNote}</span>
            <Link className="button secondary small" href={`/dashboard/servers/${server.id}/billing`}>
              {t.backups.upgrade}
            </Link>
          </div>
        ) : !backups ? (
          <p className="muted">{t.backups.unavailable}</p>
        ) : (
          <>
            <p className="muted">
              {format(keep === 1 ? t.backups.introOne : t.backups.intro, { n: keep, size: formatMb(BACKUP_BUDGET * diskLimitMb(server), locale) })}
              {live === "suspended" && ` ${t.backups.suspendedNote}`}
            </p>
            {backups.noSpace && live !== "suspended" && <p className="notice warn">{t.backups.noSpace}</p>}
            {backups.backups.length > 0 && (
              <p className="muted small">
                {format(t.backups.total, {
                  size: formatMb(Math.round(backups.backups.reduce((sum, b) => sum + b.size, 0) / 1024 ** 2), locale),
                  limit: formatMb(diskLimitMb(server), locale),
                })}{" "}
                <Link href={`/dashboard/servers/${server.id}/files/disk`}>{t.backups.diskLink}</Link>
              </p>
            )}
            <Backups
              id={server.id}
              rows={backupRows(backups.backups, locale, t.backups, (name) =>
                survivesNewBackup(backups.backups, name, keep, diskGbFor(server), nextBackupBytes(backups.backups, state?.diskMb)),
              )}
              onlyOne={keep === 1}
              locale={locale}
              canChange={live !== "suspended" && live !== "unknown"}
              t={t}
            />
          </>
        )}
      </div>
    </section>
  );
}

function backupRows(
  backups: Backup[],
  locale: string,
  t: { restoreText: string; deleteConfirm: string; deleted: string; replaceConfirm: string },
  survives: (name: string) => boolean,
): BackupRow[] {
  // Times are shown in Polish time: that's where the servers and players are.
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });
  const mb = new Intl.NumberFormat(locale, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  const gb = new Intl.NumberFormat(locale, { style: "unit", unit: "gigabyte", maximumFractionDigits: 1 });
  return backups.map((b) => {
    const date = dates.format(new Date(b.createdAt));
    const size = b.size >= 1024 ** 3 ? gb.format(b.size / 1024 ** 3) : mb.format(b.size / 1024 ** 2);
    return {
      name: b.name,
      date,
      size,
      bytes: b.size,
      kept: !!b.kept,
      restoreText: format(t.restoreText, { date }),
      copyFirst: survives(b.name),
      replaceConfirm: format(t.replaceConfirm, { date }),
      deleteConfirm: format(t.deleteConfirm, { date }),
      deleted: format(t.deleted, { date }),
    };
  });
}
