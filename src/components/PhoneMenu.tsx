"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

type Props = { links: { href: string; label: string }[]; t: { open: string; close: string };
  /** What comes after the links (logging out). */
  children?: React.ReactNode;
};

/** The top bar's links on narrow screens, where the bar has no room for them. */
export default function PhoneMenu({ links, t, children }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);
  return (
    <div className="phone-menu" ref={box}>
      <button type="button" className="secondary phone-menu-button" aria-expanded={open} aria-controls="phone-menu" aria-label={open ? t.close : t.open} onClick={() => setOpen(!open)}>
        {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
      </button>
      <nav id="phone-menu" hidden={!open} aria-label={t.open}>
        {links.map((l) => (
          <Link key={l.href} href={l.href} onClick={() => setOpen(false)}>
            {l.label}
          </Link>
        ))}
        {children}
      </nav>
    </div>
  );
}
