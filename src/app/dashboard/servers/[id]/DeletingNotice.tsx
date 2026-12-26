"use client";

import { useState, useTransition } from "react";
import { deleteNowAction, undoDeleteAction } from "../actions";
import type { Messages } from "@/i18n/messages";

/** On every page of a server its owner deleted a moment ago: when it goes for good, and the way back. */
export default function DeletingNotice({ id, text, owner, t }: { id: string; text: string; owner: boolean; t: Messages["server"]["deleting"] }) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const run = (action: () => Promise<{ error?: string } | void>) => {
    setFailed(false);
    startTransition(async () => setFailed(!!(await action())?.error));
  };
  return (
    <div className="notice warn stack" role="status">
      <span>{text}</span>
      {owner && (
        <div className="row-inline">
          <button type="button" className="small" disabled={pending} onClick={() => run(() => undoDeleteAction(id))}>
            {t.undo}
          </button>
          <button
            type="button"
            className="danger small"
            disabled={pending}
            onClick={() => {
              if (confirm(t.nowConfirm)) run(() => deleteNowAction(id));
            }}
          >
            {t.now}
          </button>
        </div>
      )}
      {failed && <span className="error">{t.failed}</span>}
    </div>
  );
}
