"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { X } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import type { RevenueDay } from "./revenueDays";

type Props = { days: RevenueDay[]; t: Messages["admin"]["revenueChart"]; locale: string };

const RANGES = [7, 30] as const;

/**
 * Money that came in each day as bars (last 7 or 30 days, Polish calendar days), with the range's sum against the same
 * number of days before. A click on a day opens who bought what that day.
 */
export default function RevenueChart({ days, t, locale }: Props) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(7);
  const [open, setOpen] = useState<RevenueDay | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  const shown = days.slice(-range);
  const before = days.slice(-2 * range, -range);
  const sum = (list: RevenueDay[]) => list.reduce((s, d) => s + d.pln, 0);
  const now = sum(shown);
  const then = sum(before);
  const max = Math.max(...shown.map((d) => d.pln), 1);
  const zl = (grosze: number, digits = 0) =>
    new Intl.NumberFormat(locale, { style: "currency", currency: "PLN", maximumFractionDigits: digits, minimumFractionDigits: digits }).format(grosze / 100);
  // Change against the range before; with nothing before there is nothing to compare.
  const change = then > 0 ? Math.round(((now - then) / then) * 100) : null;
  const trend = change === null ? "" : change > 0 ? "up" : change < 0 ? "down" : "";

  function show(day: RevenueDay) {
    setOpen(day);
    dialog.current?.showModal();
  }

  return (
    <div className="kpi card revenue-chart">
      <div className="revenue-chart-head">
        <span className="kpi-label">{t.title}</span>
        <div className="revenue-range" role="group" aria-label={t.range}>
          {RANGES.map((r) => (
            <button key={r} type="button" className={r === range ? "on" : undefined} aria-pressed={r === range} onClick={() => setRange(r)}>
              {format(t.days, { n: r })}
            </button>
          ))}
        </div>
      </div>
      <div className="kpi-row">
        <span className="kpi-value good">{zl(now, 2)}</span>
        <span className={`kpi-side revenue-trend ${trend}`} title={format(t.beforeHint, { amount: zl(then, 2), n: range })}>
          {change === null ? t.noCompare : format(t.change, { sign: change > 0 ? "+" : "", n: change, d: range })}
        </span>
      </div>
      <div className={`revenue-bars${range > 7 ? " dense" : ""}`}>
        {shown.map((d, i) => (
          <button
            key={d.key}
            type="button"
            className={`revenue-bar${d.today ? " today" : ""}${d.pln === 0 ? " empty" : ""}`}
            onClick={() => show(d)}
            aria-label={`${d.label}: ${d.total}, ${format(t.count, { n: d.items.length })}`}
          >
            <span className="revenue-bar-track">
              <span className="revenue-bar-column" style={{ height: `${Math.max(d.pln > 0 ? 3 : 1, (d.pln / max) * 100)}%` }}>
                {range === 7 && d.pln > 0 && <span className="revenue-bar-value">{zl(d.pln)}</span>}
                <span className="revenue-bar-fill" />
              </span>
            </span>
            <span className="revenue-bar-day">{range === 7 ? (d.today ? t.today : d.short) : (shown.length - 1 - i) % 5 === 0 ? (d.today ? t.today : d.date) : ""}</span>
            {/* Near an edge the bubble hangs to the inside, so the tile's side never cuts it. */}
            <span className={`revenue-tip${i < range / 3 ? " start" : i >= (range * 2) / 3 ? " end" : ""}`} aria-hidden>
              {d.label}
              <strong>{d.total}</strong>
              <span className="muted">{format(t.count, { n: d.items.length })}</span>
            </span>
          </button>
        ))}
      </div>

      <dialog
        ref={dialog}
        className="ai-dialog revenue-dialog"
        aria-labelledby="revenue-dialog-title"
        onClose={() => setOpen(null)}
        // A click on the dimmed backdrop (the dialog element itself) closes it.
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        {open && (
          <div className="stack tight">
            <div className="ai-dialog-head">
              <div>
                <h2 id="revenue-dialog-title">{open.label}</h2>
                <p className="muted small">
                  {format(t.dayTotal, { amount: open.total })} · {format(t.count, { n: open.items.length })}
                </p>
              </div>
              <button type="button" className="secondary small" aria-label={t.close} onClick={() => dialog.current?.close()}>
                <X size={20} aria-hidden />
              </button>
            </div>
            {open.items.length === 0 ? (
              <p className="muted">{t.none}</p>
            ) : (
              <div className="table-scroll card flush">
                <table className="admin-table compact">
                  <thead>
                    <tr>
                      <th>{t.time}</th>
                      <th>{t.who}</th>
                      <th>{t.what}</th>
                      <th className="num">{t.amount}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {open.items.map((p) => (
                      <tr key={p.id}>
                        <td className="nowrap muted">{p.time}</td>
                        <td>
                          <Link className="email" href={`/admin/users/${p.userId}`}>
                            {p.email}
                          </Link>
                        </td>
                        <td>
                          {p.what}
                          {p.renewal && <span className="chip">{t.renewal}</span>}
                          {p.server && (
                            <>
                              {" · "}
                              <Link href={`/admin/servers/${p.server.id}`}>{p.server.name}</Link>
                            </>
                          )}
                        </td>
                        <td className="num nowrap">
                          <strong>{p.amount}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Link href="/admin/payments?status=PAID" className="small">
              {t.allPayments}
            </Link>
          </div>
        )}
      </dialog>
    </div>
  );
}
