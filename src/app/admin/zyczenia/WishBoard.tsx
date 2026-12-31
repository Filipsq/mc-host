"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Star, Trash2, MonitorPlay } from "lucide-react";
import type { wishFilters } from "@/lib/wishes";
import { changeWish } from "./actions";

type Row = { id: string; createdAt: string; nick: string | null; text: string; favorite: boolean; onStream: boolean };
type Mode = keyof typeof wishFilters;
type Props = { rows: Row[]; total: number; count: number; mode: Mode; page: number; pages: number; pl: boolean };
const url = (filter: Mode, page = 1) => "/admin/zyczenia?filter=" + filter + "&page=" + page;

export default function WishBoard({ rows, total, count, mode, page, pages, pl }: Props) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const live = mode === "stream";
  useEffect(() => {
    if (live || page !== 1 || busy) return;
    const timer = setInterval(() => { if (!document.hidden) router.refresh(); }, 10000);
    return () => clearInterval(timer);
  }, [router, live, page, busy]);

  const anon = pl ? "Anonim" : "Anonymous";
  const title = pl ? "Życzenia noworoczne" : "New Year wishes";
  const filters = pl ? { all: "Wszystkie", custom: "Własne", preset: "Gotowe", favorite: "Ulubione" }
    : { all: "All", custom: "Original", preset: "Presets", favorite: "Favorites" };
  const pager = <div className="row">
    {page > 1 && <Link className="button secondary" href={url(mode, page - 1)}>← {pl ? "Wstecz" : "Back"}</Link>}
    {count > 0 && <span>{page} / {pages}</span>}
    {page < pages && <Link className="button secondary" href={url(mode, page + 1)}>{pl ? "Dalej" : "Next"} →</Link>}
  </div>;

  if (live) {
    const wish = rows[0];
    return <section className="wish-stage">
      <strong>MC<span>Hosting.pl</span> · 2027</strong>
      {wish ? <><blockquote>„{wish.text}”</blockquote><h2>♥ {wish.nick || anon}</h2></> :
        <p>{pl ? "Dodaj do ulubionych życzenia ze zgodą na stream." : "Star a wish with permission to stream."}</p>}
      {pager}
    </section>;
  }
  return <section className="card stack wishes">
    <div className="wish-head">
      <h2>{title} <span className="badge">{total}</span></h2>
      <a href={url("stream")} target="_blank" rel="noopener" className="button"><MonitorPlay size={18}/>{pl ? "Tryb streama" : "Stream mode"} ↗</a>
    </div>
    <p className="muted">{pl ? "Na stream trafiają tylko wpisy z gwiazdką i zgodą autora. Przed wyborem sprawdź tekst i nick." :
      "Only starred wishes with permission appear on stream. Review the text and nickname first."}</p>
    <div className="wish-head">
      <div className="row">{(Object.keys(filters) as (keyof typeof filters)[]).map(k =>
        <Link key={k} className={"button small" + (mode === k ? "" : " secondary")} href={url(k)}>{filters[k]}</Link>)}</div>
      <small className="muted">{count} / {total} {page === 1 && (pl ? "· Odświeżanie co 10 s" : "· Updates every 10 s")}</small>
    </div>
    {!rows.length && <p className="muted">{pl ? "Brak życzeń w tym widoku." : "No wishes in this view."}</p>}
    {rows.map(w => {
      const star = pl ? (w.favorite ? "Usuń z ulubionych" : "Dodaj do ulubionych") : (w.favorite ? "Unstar" : "Star");
      const remove = pl ? "Usuń życzenia" : "Delete wish";
      return <article className="wish-item" key={w.id}>
        <div>
          <div className="row"><strong>{w.nick || anon}</strong><small className="muted">{w.createdAt}</small>
            <span className={"badge " + (w.onStream ? "online" : "")}>{w.onStream ? (pl ? "Zgoda na stream" : "Stream allowed") : (pl ? "Prywatne" : "Private")}</span>
          </div>
          <p>{w.text}</p>
        </div>
        <div className="row">
          <button disabled={busy} className="secondary" title={star} aria-label={star} aria-pressed={w.favorite}
            onClick={() => start(() => changeWish(w.id, w.favorite ? "unstar" : "star"))}>
            <Star size={18} fill={w.favorite ? "#ffce62" : "none"} color={w.favorite ? "#ffce62" : "currentColor"}/>
          </button>
          <button disabled={busy} className="secondary" title={remove} aria-label={remove}
            onClick={() => { if (confirm(remove + "?\n" + w.text)) start(() => changeWish(w.id, "delete")); }}>
            <Trash2 size={17}/>
          </button>
        </div>
      </article>;
    })}
    {pages > 1 && pager}
  </section>;
}
