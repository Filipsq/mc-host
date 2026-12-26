"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Tone } from "./navIcons";

type Props = {
  /** What is inside the button that opens it, and the button's look. */
  button: ReactNode;
  className: string;
  tone?: Tone;
  title: string;
  /** Where the click goes in a browser that has no popovers. */
  fallback: string;
  children: (close: () => void) => ReactNode;
};

const WIDTH = 300;
const GAP = 8;
const hasPopovers = () => "popover" in HTMLElement.prototype;

/**
 * A button that shows a value of the server, and a small panel under it to
 * change the value right there: closed by a click elsewhere or Esc (the
 * browser's own popover does both). On a phone the panel is a sheet from the
 * bottom, and the popover itself the dark layer around it: a tap there only
 * closes the sheet, never the button that happens to be underneath.
 */
export default function QuickPop({ button, className, tone, title, fallback, children }: Props) {
  const id = useId();
  const router = useRouter();
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => panel.current?.hidePopover();
  // Clicked before this script was ready, it has nothing in it yet: opened again, now with its content.
  useEffect(() => {
    const el = panel.current!;
    if (!hasPopovers() || !el.matches(":popover-open")) return;
    el.hidePopover();
    el.showPopover();
  }, []);

  // Under the button, or above it when there is more room, never past the window's edge.
  const place = () => {
    const from = opener.current!.getBoundingClientRect();
    const style = panel.current!.style;
    const below = window.innerHeight - from.bottom - 2 * GAP;
    const above = from.top - 2 * GAP;
    const up = below < 280 && above > below;
    const right = document.documentElement.clientWidth - WIDTH - 12;
    style.setProperty("--x", `${Math.max(12, Math.min(from.left, right)) + window.scrollX}px`);
    style.setProperty("--y", `${(up ? from.top - GAP : from.bottom + GAP) + window.scrollY}px`);
    style.setProperty("--room", `${up ? above : below}px`);
    panel.current!.classList.toggle("up", up);
  };

  return (
    <>
      <button
        ref={opener}
        type="button"
        className={className}
        data-tone={tone}
        popoverTarget={id}
        aria-expanded={open}
        onClick={() => !hasPopovers() && router.push(fallback)}
      >
        {button}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        className="quick-pop"
        data-tone={tone}
        role="dialog"
        aria-label={title}
        style={{ "--w": `${WIDTH}px` } as CSSProperties}
        onBeforeToggle={(e) => {
          if (e.newState !== "open") return;
          place();
          setOpen(true);
        }}
        // Emptied only once it is closed: until then the browser still has to give the focus back to the button.
        onToggle={(e) => e.newState === "closed" && setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        {open && (
          <div className="quick-pop-panel">
            <p className="quick-pop-title">{title}</p>
            {children(close)}
          </div>
        )}
      </div>
    </>
  );
}
