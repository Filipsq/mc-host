"use client";

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import type { BackupRow } from "./Backups";
import NoticeDialog from "./NoticeDialog";

/** Before a backup goes back over the server: what it replaces, and a copy of how things are now where there's room for one. */
export default function RestoreDialog({ row, onClose, onRestore, t }: { row: BackupRow; onClose: () => void; onRestore: (copyFirst: boolean) => void; t: Messages["server"]["backups"] }) {
  const [copyFirst, setCopyFirst] = useState(row.copyFirst);
  return (
    <NoticeDialog
      open
      onClose={onClose}
      badge={
        <>
          <RotateCcw size={15} aria-hidden /> {row.date}
        </>
      }
      title={t.restoreTitle}
      closeLabel={t.cancel}
      actions={
        <>
          <button type="button" onClick={() => onRestore(copyFirst)}>
            {t.restore}
          </button>
          <button type="button" className="secondary" onClick={onClose}>
            {t.cancel}
          </button>
        </>
      }
    >
      <p className="queue-text">{row.restoreText}</p>
      <p className="muted small">{t.restoreKeeps}</p>
      {row.copyFirst ? (
        <label className="check">
          <input type="checkbox" checked={copyFirst} onChange={(e) => setCopyFirst(e.target.checked)} />
          <span className="stack-tight">
            <span>{t.copyFirst}</span>
            <span className="muted small">{t.copyFirstHint}</span>
          </span>
        </label>
      ) : (
        <p className="notice warn small">{t.noCopyFirst}</p>
      )}
    </NoticeDialog>
  );
}
