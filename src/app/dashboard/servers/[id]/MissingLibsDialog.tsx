"use client";

import { useEffect, useRef } from "react";
import { PuzzleIcon, X } from "lucide-react";
import type { Messages } from "@/i18n/messages";

export type MissingLibsT = Messages["server"]["missingLibs"];
export type MissingLib = { mod: string; lib: string };

/**
 * Tells the owner that a mod needs a library the server can't get for its
 * Minecraft and loader, so the mod can't run there. `when` picks the words:
 * adding such a mod (main button: don't add; `onAnyway` tries it anyway), or a
 * start that stopped on one (main button: `onYes`, remove it and start).
 * "no", the X or a click outside call onNo.
 */
export default function MissingLibsDialog({
  open,
  when,
  libs,
  version,
  pending,
  error,
  onYes,
  onNo,
  t,
}: {
  open: boolean;
  when: "add" | "crash";
  libs: MissingLib[];
  version: string;
  pending: boolean;
  error?: string;
  onYes?: () => void;
  onNo: () => void;
  t: MissingLibsT;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      d.focus();
    } else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="queue-dialog alpha-dialog"
      tabIndex={-1}
      aria-labelledby="libs-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onNo();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onNo();
      }}
    >
      <button className="queue-close" aria-label={t.close} disabled={pending} onClick={onNo}>
        <X size={18} aria-hidden />
      </button>
      <span className="alpha-badge libs-badge" aria-hidden>
        <PuzzleIcon size={24} />
        {t.badge}
      </span>
      <h3 id="libs-dialog-title">{when === "add" ? t.addTitle : t.crashTitle}</h3>
      <ul className="libs-list">
        {libs.map((l) => (
          <li key={`${l.mod}|${l.lib}`}>
            {t.line.replace("{mod}", l.mod).replace("{lib}", l.lib).replace("{version}", version)}
          </li>
        ))}
      </ul>
      <p className="queue-text">{when === "add" ? t.addText : t.crashText}</p>
      {error && <p className="error small">{error}</p>}
      <div className="queue-actions">
        {when === "add" ? (
          <>
            <button autoFocus disabled={pending} onClick={onNo}>
              {t.noAdd}
            </button>
            {onYes && (
              <button className="secondary" disabled={pending} onClick={onYes}>
                {pending ? t.working : t.anyway}
              </button>
            )}
          </>
        ) : (
          <>
            {onYes && (
              <button autoFocus disabled={pending} onClick={onYes}>
                {pending ? t.working : t.removeStart}
              </button>
            )}
            <button className="secondary" disabled={pending} onClick={onNo}>
              {t.toMods}
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}
