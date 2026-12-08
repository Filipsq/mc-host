"use client";

import { useEffect, useState, useTransition } from "react";
import { Hammer, Loader2 } from "lucide-react";
import { ADMIN_WORK_BEAT_MS } from "@/lib/adminWork";
import type { Messages } from "@/i18n/messages";
import { setAdminWorkAction } from "./adminWorkActions";

/**
 * In the admin's banner over someone's server: "Pracuję na serwerze" puts the
 * "Admin pracuje" window on the owner's screen. While it's on, this panel
 * renews it every minute; "Skończyłem" (or closing the panel) ends it.
 */
export default function AdminWorkToggle({ id, initial, t }: { id: string; initial: boolean; t: Messages["admin"]["work"] }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!on) return;
    const beat = setInterval(() => void setAdminWorkAction(id, true).catch(() => {}), ADMIN_WORK_BEAT_MS);
    return () => clearInterval(beat);
  }, [id, on]);

  function toggle() {
    const next = !on;
    startTransition(async () => {
      const result = await setAdminWorkAction(id, next).catch(() => ({ ok: false }));
      setError(!result.ok);
      if (result.ok) setOn(next);
    });
  }

  return (
    <div className="admin-work">
      <button type="button" className={on ? "button small" : "button secondary small"} onClick={toggle} disabled={pending} aria-pressed={on}>
        {pending ? <Loader2 size={16} className="spin" aria-hidden /> : <Hammer size={16} aria-hidden />}
        {on ? t.stop : t.start}
      </button>
      <span className={on ? "admin-work-note on" : "admin-work-note"}>{error ? t.failed : on ? t.on : t.hint}</span>
    </div>
  );
}
