import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HandCoins } from "lucide-react";
import AutoRefresh from "@/components/AutoRefresh";
import { db } from "@/lib/db";
import { monthlyWithAddons, serverAddons } from "@/lib/addons";
import { CHIP_IN_AMOUNTS, CHIP_IN_MAX, CHIP_IN_MIN, canChipIn, chipInByToken, chipInsOn, paidFarAhead } from "@/lib/chipIn";
import { formatPrice } from "@/lib/plans";
import { censor } from "@/lib/profanity";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import ChipInForm from "./ChipInForm";

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ wplata?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ token }, all] = await Promise.all([params, getMessages()]);
  const server = await chipInByToken(token);
  // For the preview in a chat; kept out of search, since the link is for friends.
  return { title: server ? format(all.chipIn.title, { server: censor(server.name) }) : undefined, description: all.chipIn.description, robots: { index: false } };
}

/** Where friends put in a few złoty for the server, without an account. */
export default async function ChipInPage({ params, searchParams }: Props) {
  const [{ token }, { wplata }, all, { locale }] = await Promise.all([params, searchParams, getMessages(), getPreferences()]);
  const server = await chipInByToken(token);
  if (!server) notFound();
  const t = all.chipIn;
  const [list, mine] = await Promise.all([
    db.chipIn.findMany({ where: { serverId: server.id, paidAt: { not: null } }, orderBy: { paidAt: "desc" }, take: 12, select: { id: true, name: true, amount: true } }),
    wplata ? db.chipIn.findFirst({ where: { paymentId: wplata, serverId: server.id }, select: { paidAt: true, createdAt: true } }) : null,
  ]);
  const now = new Date();
  const active = !!server.paidUntil && server.paidUntil > now;
  const date = server.paidUntil?.toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }) ?? "";
  // Waiting for CashBill; after a while with no answer they most likely gave up on its page.
  const waiting = !!mine && !mine.paidAt && now.getTime() - mine.createdAt.getTime() < 60 * 60_000;
  const open = chipInsOn() && canChipIn(server);
  return (
    <main className="narrow stack">
      <h1 className="chip-in-title">
        <HandCoins size={28} aria-hidden /> {format(t.title, { server: censor(server.name) })}
      </h1>
      {mine?.paidAt && <p className="notice success" role="status">{format(t.thanks, { date })}</p>}
      {waiting && <p className="notice" role="status">{t.waiting}</p>}
      {waiting && <AutoRefresh everyMs={5000} />}
      <p>{format(active ? t.paidUntil : t.notPaid, { plan: all.plans[server.plan], date })}</p>
      {!open ? (
        <p className="notice">{t.closed}</p>
      ) : paidFarAhead(server, now) ? (
        <p className="notice success">{t.enough}</p>
      ) : (
        <ChipInForm
          token={token}
          amounts={CHIP_IN_AMOUNTS}
          min={CHIP_IN_MIN}
          max={CHIP_IN_MAX}
          monthly={monthlyWithAddons(server.plan, serverAddons(server), "PLN")}
          from={(active ? server.paidUntil! : now).getTime()}
          locale={locale}
          t={t}
          consent={all.legal.startNow}
          legal={all.legal}
        />
      )}
      {list.length > 0 && (
        <section className="stack-tight">
          <h2>{t.who}</h2>
          <ul className="chip-in-list card">
            {list.map((c) => (
              <li key={c.id}>
                <span>{censor(c.name)}</span>
                <strong>{formatPrice(c.amount / 100, "PLN", locale)}</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
