"use client";

import { useState, useTransition } from "react";
import { Archive, Download, RotateCcw, Trash2 } from "lucide-react";
import { deleteBackupsAction, restoreBackupAction, startBackupAction } from "../actions";
import RestoreDialog from "./RestoreDialog";
import { useServerJob } from "./JobProvider";
import { format, type Messages } from "@/i18n/messages";

// Texts that name the backup come ready-made, so the dictionaries stay on the server.
export type BackupRow = {
  name: string;
  date: string;
  size: string;
  bytes: number;
  restoreText: string;
  copyFirst: boolean; // there is room for a copy of now without losing this one
  replaceConfirm: string;
  deleteConfirm: string;
  deleted: string;
};

type Props = {
  id: string;
  rows: BackupRow[]; // newest first
  onlyOne: boolean; // the plan keeps a single backup: a new one replaces it
  canChange: boolean; // false while suspended: downloads only
  locale: string;
  t: Messages["server"];
};

// "Usuń starsze" keeps this many of the newest backups.
const KEEP_NEWEST = 3;

export default function Backups({ id, rows, onlyOne, canChange, locale, t }: Props) {
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"backingUp" | "restoring" | "deleting" | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const [restoring, setRestoring] = useState<BackupRow | null>(null);

  const { job, watch } = useServerJob();

  function run(
    kind: "backingUp" | "restoring" | "deleting",
    action: () => Promise<{ error?: keyof Messages["server"]["errors"] }>,
    done?: string,
  ) {
    setMessage(null);
    setBusy(kind);
    startTransition(async () => {
      const result = await action();
      setBusy(null);
      if (result.error) setMessage({ text: t.errors[result.error], error: true });
      // A backup or a restore goes on in its window; deleting is done.
      else if (kind !== "deleting") watch();
      else if (done) setMessage({ text: done, error: false });
    });
  }

  const older = rows.slice(KEEP_NEWEST);
  const olderSize = (() => {
    const bytes = older.reduce((sum, r) => sum + r.bytes, 0);
    const gb = bytes >= 1024 ** 3;
    return new Intl.NumberFormat(locale, { style: "unit", unit: gb ? "gigabyte" : "megabyte", maximumFractionDigits: 1 }).format(
      bytes / 1024 ** (gb ? 3 : 2),
    );
  })();

  return (
    <div className="stack">
      {canChange && (
        <div className="row wrap">
          <button className="secondary" disabled={pending || !!job} onClick={() => {
              if (onlyOne && rows[0] && !confirm(rows[0].replaceConfirm)) return;
              run("backingUp", () => startBackupAction(id));
            }}>
            <Archive size={16} aria-hidden /> {t.backups.backUpNow}
          </button>
          {older.length > 0 && (
            <button
              className="secondary"
              disabled={pending}
              onClick={() => {
                if (!confirm(format(t.backups.deleteOldConfirm, { count: older.length, size: olderSize, n: KEEP_NEWEST }))) return;
                run(
                  "deleting",
                  () =>
                    deleteBackupsAction(
                      id,
                      older.map((r) => r.name),
                    ),
                  format(t.backups.deletedOld, { count: older.length }),
                );
              }}
            >
              <Trash2 size={16} aria-hidden /> {format(t.backups.deleteOld, { n: KEEP_NEWEST })}
            </button>
          )}
          {busy && busy !== "restoring" && <span className="muted small">{t.backups[busy]}</span>}
          {!busy && job?.kind === "backup" && (
            <span className="muted small">
              {t.backups.backingUp} {job.percent}%
            </span>
          )}
        </div>
      )}
      {message && <p className={message.error ? "error" : "notice success"}>{message.text}</p>}
      {rows.length === 0 ? (
        <p className="muted">{t.backups.empty}</p>
      ) : (
        <ul className="backup-list">
          {rows.map((b) => (
            <li key={b.name}>
              <span>
                <strong>{b.date}</strong> <span className="muted small">· {b.size}</span>
              </span>
              <span className="backup-actions">
                <a className="button secondary small" href={`/api/servers/${id}/backups/${b.name}`} download>
                  <Download size={15} aria-hidden /> {t.backups.download}
                </a>
                {canChange && (
                  <button
                    className="secondary small"
                    disabled={pending || !!job}
                    onClick={() => setRestoring(b)}
                  >
                    <RotateCcw size={15} aria-hidden /> {t.backups.restore}
                  </button>
                )}
                {canChange && (
                  <button
                    className="small danger"
                    disabled={pending}
                    title={t.backups.delete}
                    aria-label={`${t.backups.delete}: ${b.date}`}
                    onClick={() => {
                      if (!confirm(b.deleteConfirm)) return;
                      run("deleting", () => deleteBackupsAction(id, [b.name]), b.deleted);
                    }}
                  >
                    <Trash2 size={15} aria-hidden />
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {restoring && (
        <RestoreDialog
          row={restoring}
          onClose={() => setRestoring(null)}
          onRestore={(copyFirst) => {
            setRestoring(null);
            run("restoring", () => restoreBackupAction(id, restoring.name, copyFirst));
          }}
          t={t.backups}
        />
      )}
    </div>
  );
}
