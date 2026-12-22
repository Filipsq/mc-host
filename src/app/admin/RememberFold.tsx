"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A folded section that stays the way this browser last left it, so an admin who wants it open opens it once. */
export default function RememberFold({ id, title, extra, children }: { id: string; title: string; extra?: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const key = `admin-fold-${id}`;
  useEffect(() => {
    try {
      if (localStorage.getItem(key) === "1") ref.current!.open = true;
    } catch {
      // Storage can be blocked; the section then just starts folded.
    }
  }, [key]);
  return (
    <details
      ref={ref}
      className="fold"
      onToggle={(e) => {
        try {
          localStorage.setItem(key, e.currentTarget.open ? "1" : "0");
        } catch {}
      }}
    >
      <summary>
        {title}
        {extra && <span className="fold-extra">{extra}</span>}
      </summary>
      <div className="fold-body stack tight">{children}</div>
    </details>
  );
}
