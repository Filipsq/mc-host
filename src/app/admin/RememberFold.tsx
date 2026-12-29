"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A section that folds and stays the way this browser last left it; `open` is how it starts before anyone touched it. */
export default function RememberFold({ id, title, extra, open = false, children }: { id: string; title: string; extra?: ReactNode; open?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const key = `admin-fold-${id}`;
  useEffect(() => {
    try {
      const left = localStorage.getItem(key);
      if (left !== null) ref.current!.open = left === "1";
    } catch {
      // Storage can be blocked; the section then just starts as usual.
    }
  }, [key]);
  return (
    <details
      ref={ref}
      open={open}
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
