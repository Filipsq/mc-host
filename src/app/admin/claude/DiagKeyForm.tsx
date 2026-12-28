"use client";

import { useState, useTransition } from "react";
import { Copy, KeyRound } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import { copyText } from "@/lib/copyText";
import { createDiagKeyAction, removeDiagKeyAction, type DiagKeyState } from "./actions";

export default function DiagKeyForm({ hasKey, t }: { hasKey: boolean; t: Messages["admin"]["claude"] }) {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<DiagKeyState>({});
  const [copied, setCopied] = useState(false);
  const run = (action: () => Promise<DiagKeyState>) =>
    startTransition(async () => {
      setCopied(false);
      setState(await action().catch(() => ({ error: "failed" as const })));
    });
  return (
    <div className="stack">
      <p>{hasKey ? t.active : t.none}</p>
      <div className="row">
        <button type="button" disabled={pending} onClick={() => (!hasKey || confirm(t.confirmNew)) && run(createDiagKeyAction)}>
          <KeyRound size={16} aria-hidden /> {hasKey ? t.renew : t.create}
        </button>
        {hasKey && (
          <button type="button" className="secondary" disabled={pending} onClick={() => confirm(t.confirmRemove) && run(removeDiagKeyAction)}>
            {t.remove}
          </button>
        )}
      </div>
      {state.key && (
        <div className="stack tight">
          <p className="notice success">{t.showOnce}</p>
          <input className="mono" readOnly value={state.key} onFocus={(e) => e.currentTarget.select()} aria-label={t.keyLabel} />
          <div>
            <button type="button" onClick={async () => setCopied(await copyText(state.key ?? ""))}>
              <Copy size={16} aria-hidden /> {copied ? t.copied : t.copy}
            </button>
          </div>
        </div>
      )}
      {state.error && <p className="notice warn">{t.failed}</p>}
    </div>
  );
}
