import type { Metadata } from "next";
import Link from "next/link";
import { Coins } from "lucide-react";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { paysafecardEnabled } from "@/lib/cashbill";
import { mcoinShopOn } from "@/lib/mcoins";
import AutoRefresh from "@/components/AutoRefresh";
import McoinBuyForm from "./McoinBuyForm";

export async function generateMetadata(): Promise<Metadata> {
  const t = (await getMessages()).mcoins;
  return { title: t.title, description: t.subtitle };
}

type Props = { searchParams: Promise<{ kupiono?: string; anulowano?: string }> };

// Mcoins for the own mchosting.pl network (src/lib/mcoins.ts). The network's
// in-game "you have N mcoins" buttons link here (Mcoins.SHOP_URL in Filipsq/mc-server).
export default async function McoinPage({ searchParams }: Props) {
  const [session, all, { locale }, { kupiono, anulowano }] = await Promise.all([getSession(), getMessages(), getPreferences(), searchParams]);
  const t = all.mcoins;
  const userId = session?.user?.id;
  const on = mcoinShopOn();
  const orders = userId
    ? await db.mcoinOrder.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 })
    : [];
  // Orders that never got paid stay hidden, except the one just bought.
  const visible = orders.filter((o) => o.paidAt || o.id === kupiono);
  const waiting = !!kupiono && orders.some((o) => o.id === kupiono && !o.paidAt);
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });

  return (
    <main className="wide-form stack">
      <h1>
        <Coins size={28} aria-hidden /> {t.title}
      </h1>
      <p className="muted">{t.subtitle}</p>

      {kupiono && <p className="notice success">{t.boughtNotice}</p>}
      {anulowano && <p className="notice">{t.cancelled}</p>}
      {waiting && <AutoRefresh everyMs={5000} />}

      <div className="card stack">
        <h2>{t.howTitle}</h2>
        <ol className="invite-steps">
          {t.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      </div>

      {!on ? (
        <p className="notice">{t.off}</p>
      ) : (
        <>
          <McoinBuyForm t={t} billing={all.billing} legal={all.legal} locale={locale} cashbill={paysafecardEnabled("PLN")} signedIn={!!userId} />
          {!userId && (
            <div className="card stack">
              <p className="muted">{t.signInToBuy}</p>
              <div className="row">
                <Link className="button" href="/signup">{t.signUp}</Link>
                <Link className="button secondary" href="/login">{t.logIn}</Link>
              </div>
            </div>
          )}
        </>
      )}

      {visible.length > 0 && (
        <div className="card stack">
          <h2>{t.boughtTitle}</h2>
          <div className="table-scroll">
            <table className="creator-table">
              <thead>
                <tr>
                  <th>{t.columns.date}</th>
                  <th>{t.columns.nick}</th>
                  <th>{t.columns.mcoins}</th>
                  <th>{t.columns.status}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((o) => (
                  <tr key={o.id}>
                    <td className="nowrap">{date.format(o.createdAt)}</td>
                    <td>{o.nick}</td>
                    <td>{o.mcoins}</td>
                    <td>
                      {o.deliveredAt ? (
                        <span className="badge online">{format(t.statusDelivered, { date: date.format(o.deliveredAt) })}</span>
                      ) : o.paidAt ? (
                        <span className="muted small">{t.statusPaid}</span>
                      ) : (
                        <span className="muted small">{t.statusPending}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </main>
  );
}
