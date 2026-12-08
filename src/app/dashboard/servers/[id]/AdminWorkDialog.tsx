"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Hammer } from "lucide-react";
import { ADMIN_WORK_POLL_MS } from "@/lib/adminWork";
import type { Messages } from "@/i18n/messages";

type Phase = "idle" | "working" | "done";

/**
 * The "Admin pracuje" window on the owner's (or a friend's) panel. It asks
 * every few seconds whether an admin is working on the server; while one is,
 * a window in the middle covers the panel and can't be closed. When the
 * admin is done it says so, and its button reloads the panel with the changes.
 */
export default function AdminWorkDialog({ id, initial, t }: { id: string; initial: boolean; t: Messages["server"]["adminWork"] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<Phase>(initial ? "working" : "idle");

  useEffect(() => {
    let stopped = false;
    async function ask() {
      if (document.visibilityState !== "visible") return;
      const res = await fetch(`/api/servers/${id}/admin-work`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok || stopped) return;
      const { working } = (await res.json()) as { working: boolean };
      setPhase((was) => (working ? "working" : was === "working" ? "done" : was));
    }
    const timer = setInterval(ask, ADMIN_WORK_POLL_MS);
    // Back to a tab left in the background: ask at once, not after the next tick.
    const onShow = () => void ask();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [id]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (phase !== "idle" && !d.open) {
      d.showModal();
      d.focus();
    } else if (phase === "idle" && d.open) d.close();
  }, [phase]);

  function finish() {
    setPhase("idle");
    router.refresh();
  }

  const done = phase === "done";
  return (
    <dialog
      ref={dialog}
      className="queue-dialog alpha-dialog admin-work-dialog"
      tabIndex={-1}
      aria-labelledby="admin-work-title"
      aria-describedby="admin-work-text"
      // Esc doesn't get past it while the admin works; once done it closes like the button.
      onCancel={(e) => {
        e.preventDefault();
        if (done) finish();
      }}
    >
      {done ? (
        <span className="alpha-badge admin-work-done-badge">
          <Check size={16} aria-hidden /> {t.doneBadge}
        </span>
      ) : (
        <span className="alpha-badge">
          <Hammer size={16} aria-hidden /> {t.badge}
        </span>
      )}
      {!done && (
        <div className="admin-work-scene" aria-hidden>
          <span className="admin-work-block" />
          <Hammer size={34} className="admin-work-hammer" />
        </div>
      )}
      <h3 id="admin-work-title">{done ? t.doneTitle : t.title}</h3>
      <p id="admin-work-text" className="queue-text">
        {done ? t.doneText : t.text}
      </p>
      {done ? (
        <div className="queue-actions">
          <button type="button" onClick={finish} autoFocus>
            {t.ok}
          </button>
        </div>
      ) : (
        <p className="admin-work-wait" role="status">
          <span className="admin-work-bar" aria-hidden />
          {t.waiting}
        </p>
      )}
    </dialog>
  );
}
