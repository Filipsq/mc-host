"use client";

import { useEffect, useRef } from "react";
import { FlaskConical, X } from "lucide-react";
import type { Messages } from "@/i18n/messages";

export type AlphaT = Messages["server"]["alphaMods"];

/**
 * Asks the owner whether mods with only alpha (test) builds may install on
 * this server, at their own risk. Opens when mounted with `open`; "yes" calls
 * onYes, "no", the X or a click outside call onNo. `when` picks the words:
 * adding such a mod, or a start that stopped on one.
 */
export default function AlphaModsDialog({
  open,
  when,
  mods,
  pending,
  error,
  onYes,
  onNo,
  t,
}: {
  open: boolean;
  when: "add" | "crash";
  mods: string[];
  pending: boolean;
  error?: string;
  onYes: () => void;
  onNo: () => void;
  t: AlphaT;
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

  const names = mods.length ? mods.map((m) => `„${m}”`).join(", ") : t.someMod;
  return (
    <dialog
      ref={dialog}
      className="queue-dialog alpha-dialog"
      tabIndex={-1}
      aria-labelledby="alpha-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onNo();
      }}
      onClick={(e) => {
        // A click on the dimmed background outside the box says no.
        if (e.target === e.currentTarget && !pending) onNo();
      }}
    >
      <button className="queue-close" aria-label={t.close} disabled={pending} onClick={onNo}>
        <X size={18} aria-hidden />
      </button>
      <span className="alpha-badge" aria-hidden>
        <FlaskConical size={26} />
        alpha
      </span>
      <h3 id="alpha-dialog-title">{when === "add" ? t.addTitle : t.crashTitle}</h3>
      <p className="queue-text">{(when === "add" ? t.text : t.crashText).replace("{mods}", names)}</p>
      <p className="notice warn small">{t.risk}</p>
      {error && <p className="error small">{error}</p>}
      <div className="queue-actions">
        <button disabled={pending} onClick={onYes}>
          {pending ? t.working : when === "add" ? t.yesAdd : t.yesStart}
        </button>
        <button className="secondary" autoFocus disabled={pending} onClick={onNo}>
          {when === "add" ? t.noAdd : t.noCrash}
        </button>
      </div>
    </dialog>
  );
}
