"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/**
 * A window in the middle of the screen for things the owner has to know
 * before going on (the queue window's box). Esc, the X or a click outside
 * call onClose. `tone` colours the badge: amber for "do this first", red for
 * "this was taken away".
 */
export default function NoticeDialog({
  open,
  onClose,
  badge,
  tone = "warn",
  title,
  closeLabel,
  children,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  badge: ReactNode;
  tone?: "warn" | "error";
  title: string;
  closeLabel: string;
  children: ReactNode;
  actions: ReactNode;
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
      aria-labelledby="notice-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <button className="queue-close" aria-label={closeLabel} onClick={onClose}>
        <X size={18} aria-hidden />
      </button>
      <span className={tone === "error" ? "alpha-badge libs-badge" : "alpha-badge"}>{badge}</span>
      <h3 id="notice-dialog-title">{title}</h3>
      {children}
      <div className="queue-actions">{actions}</div>
    </dialog>
  );
}
