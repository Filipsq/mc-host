"use client";

import { useState, useTransition } from "react";
import { File, Folder, RotateCcw, Trash2 } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import { trashAction } from "../actions";

type Row = { id: string; path: string; dir: boolean; note: string };

export default function TrashList({ id, rows, canChange, t }: { id: string; rows: Row[]; canChange: boolean; t: Messages["files"] }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  function run(op: Parameters<typeof trashAction>[1], done: string) {
    setMessage(null);
    startTransition(async () => {
      const { error } = await trashAction(id, op);
      // "exists" here means something new lies where it was.
      setMessage(error ? { text: error === "exists" ? t.trash.exists : t.errors[error], error: true } : { text: done, error: false });
    });
  }

  return (
    <div className="stack">
      {message && <p className={message.error ? "error" : "notice success"}>{message.text}</p>}
      <div className="card">
        <ul className="backup-list">
          {rows.map((r) => (
            <li key={r.id}>
              <span className="trash-name">
                {r.dir ? <Folder size={18} aria-hidden className="file-icon dir" /> : <File size={18} aria-hidden className="file-icon" />}
                <span>
                  <strong>{r.path}</strong>
                  <br />
                  <span className="muted small">{r.note}</span>
                </span>
              </span>
              {canChange && (
                <button className="secondary small" disabled={pending} onClick={() => run({ restore: r.id }, format(t.trash.restored, { path: r.path }))}>
                  <RotateCcw size={15} aria-hidden /> {t.trash.restore}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {canChange && (
        <div>
          <button className="danger small" disabled={pending} onClick={() => confirm(t.trash.emptyConfirm) && run("empty", t.trash.emptied)}>
            <Trash2 size={15} aria-hidden /> {t.trash.emptyNow}
          </button>
        </div>
      )}
    </div>
  );
}
