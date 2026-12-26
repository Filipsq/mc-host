"use client";

import { useState } from "react";
import { deleteNowAction, undoDeleteAction } from "../actions";
import type { Messages } from "@/i18n/messages";

/** On every page of a server its owner deleted a moment ago: when it goes for good, and the way back. */
export default function DeletingNotice({ id, text, owner, t }: { id: string; text: string; owner: boolean; t: Messages["server"]["deleting"] }) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async (action: () => Promise<{ error?: string }>, next: string) => {
    setFailed(false);
    setPending(true);
    const { error } = await action().catch(() => ({ error: "failed" }));
    // A full load, so every part of the panel shows the server as it is now.
    if (!error) return window.location.assign(next);
    setFailed(true);
    setPending(false);
  };
  return (
    <div className="notice warn stack" role="status">
      <span>{text}</span>
      {owner && (
        <div className="row-inline">
          <button type="button" className="small" disabled={pending} onClick={() => run(() => undoDeleteAction(id), `/dashboard/servers/${id}`)}>
            {t.undo}
          </button>
          <button
            type="button"
            className="danger small"
            disabled={pending}
            onClick={() => {
              if (confirm(t.nowConfirm)) run(() => deleteNowAction(id), "/dashboard");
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
