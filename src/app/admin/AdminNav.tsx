"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Messages } from "@/i18n/messages";

// What an admin opens every day; the rest is under "Więcej", with its own count when something waits there.
const MAIN = [
  ["/admin", "overview"],
  ["/admin/servers", "servers"],
  ["/admin/users", "users"],
  ["/admin/payments", "payments"],
  ["/admin/support", "support"],
] as const;
const MORE = [
  ["/admin/chat", "chat"],
  ["/admin/reviews", "reviews"],
  ["/admin/announcement", "announcement"],
  ["/admin/hytale", "hytale"],
] as const;

type Entry = (typeof MAIN)[number] | (typeof MORE)[number];
type Props = { labels: Messages["admin"]["nav"]; counts: Partial<Record<Entry[1], number>> };

export default function AdminNav({ labels, counts }: Props) {
  const path = usePathname();
  const more = useRef<HTMLDetailsElement>(null);

  // The menu closes after picking a page, on a click elsewhere and on Escape.
  useEffect(() => {
    if (more.current) more.current.open = false;
  }, [path]);
  useEffect(() => {
    const close = (e: Event) => {
      const menu = more.current;
      if (!menu?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.contains(e.target as Node)) menu.open = false;
    };
    document.addEventListener("click", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  const link = ([href, key]: Entry) => {
    const active = href === "/admin" ? path === href : path.startsWith(href);
    return (
      <Link key={href} href={href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
        {labels[key]}
        {(counts[key] ?? 0) > 0 && <span className="count-badge">{counts[key]}</span>}
      </Link>
    );
  };
  const current = MORE.find(([href]) => path.startsWith(href));
  const waiting = MORE.reduce((sum, [, key]) => sum + (counts[key] ?? 0), 0);

  return (
    <nav className="admin-nav">
      <div className="tabs">{MAIN.map(link)}</div>
      <details ref={more} className="admin-more">
        <summary className={current ? "active" : undefined}>
          {current ? labels[current[1]] : labels.more}
          {waiting > 0 && <span className="count-badge">{waiting}</span>} <span aria-hidden>▾</span>
        </summary>
        <div className="admin-more-menu">{MORE.map(link)}</div>
      </details>
    </nav>
  );
}
