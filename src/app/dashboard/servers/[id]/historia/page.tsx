import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { BAD_EVENTS, serverHistory, type HistoryEntry } from "@/lib/serverEvents";
import { getMessages, getPreferences } from "@/i18n/server";
import { panelTitle } from "@/lib/panelTitle";
import PanelTitle from "../PanelTitle";

export const generateMetadata = panelTitle((t) => t.ownHistory.title);

const PAGE = 100;
const MONEY = new Set<HistoryEntry["kind"]>(["payment", "upgrade", "paymentGift", "chipIn"]);
// Their detail is the game machine's name, which only means something to admins.
const MACHINE_DETAIL = new Set<HistoryEntry["kind"]>(["start", "linkStart", "restart", "queueStart", "move"]);
const FILTERS = { wszystko: () => true, platnosci: (e: HistoryEntry) => MONEY.has(e.kind), awarie: (e: HistoryEntry) => BAD_EVENTS.has(e.kind) || e.kind === "repair" };
type Filter = keyof typeof FILTERS;

/** What happened to the server and who did it: the same log admins see, in the owner's words. */
export default async function HistoryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ co?: string }> }) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, { co }] = await Promise.all([params, searchParams]);
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server) notFound();
  const filter: Filter = co && Object.hasOwn(FILTERS, co) ? (co as Filter) : "wszystko";
  const [all, { locale }, log] = await Promise.all([getMessages(), getPreferences(), serverHistory(server.id, 500)]);
  const t = all.ownHistory;
  const kinds: Record<string, string> = { ...all.admin.history.kinds, ...t.kinds };
  const list = log.filter(FILTERS[filter]).slice(0, PAGE);
  const day = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" });
  const time = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone: "Europe/Warsaw" });
  const days = new Map<string, HistoryEntry[]>();
  for (const e of list) days.set(day.format(e.at), [...(days.get(day.format(e.at)) ?? []), e]);

  return (
    <div className="stack">
      <PanelTitle page="history">{t.title}</PanelTitle>
      <nav className="row-inline wrap" aria-label={t.show}>
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <Link key={f} className={f === filter ? "chip active" : "chip"} aria-current={f === filter ? "page" : undefined} href={f === "wszystko" ? "?" : `?co=${f}`}>
            {t.filters[f]}
          </Link>
        ))}
      </nav>
      {list.length === 0 && <p className="card muted">{t.empty}</p>}
      {[...days].map(([date, entries]) => (
        <section key={date} className="card stack-tight">
          <h3>{date}</h3>
          <ol className="srv-history">
            {entries.map((e) => {
              const who = e.actor === "friend" ? e.actorEmail : e.actor === "admin" ? t.admin : null;
              return (
                <li key={e.id} className={BAD_EVENTS.has(e.kind) ? "bad" : MONEY.has(e.kind) ? "money" : undefined}>
                  <time dateTime={e.at.toISOString()}>{time.format(e.at)}</time>
                  <span className="srv-history-what">
                    <strong>{kinds[e.kind] ?? e.kind}</strong>
                    {e.detail && !MACHINE_DETAIL.has(e.kind) && <span className="srv-history-detail"> {e.detail}</span>}
                    {who && <span className="srv-history-who"> · {who}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
      {list.length === PAGE && <p className="muted small">{t.last}</p>}
    </div>
  );
}
