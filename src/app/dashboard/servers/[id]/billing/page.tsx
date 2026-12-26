import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowUpCircle, CalendarClock, RefreshCw } from "lucide-react";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { getOwnedServer } from "@/lib/servers";
import { addonOptions, planOptions } from "@/lib/planOptions";
import { addonFits, serverAddons } from "@/lib/addons";
import { formatPrice, plans } from "@/lib/plans";
import { canUpgrade } from "@/lib/upgrade";
import { START_OFFER_DISCOUNT, startOfferEnds } from "@/lib/startOffer";
import { BLACK_FRIDAY_DISCOUNT, blackFridayOn } from "@/lib/blackFriday";
import { CHRISTMAS_DISCOUNT, isChristmasCode } from "@/lib/christmas";
import { CREATOR_DISCOUNT } from "@/lib/creator";
import { HALLOWEEN_DISCOUNT, isHalloweenCode } from "@/lib/halloween";
import { RENEW_CODE_DISCOUNT, activeRenewCode } from "@/lib/renewCode";
import { RENEW_BEFORE_MS } from "@/lib/renewal";
import { renewalPriceFor } from "@/lib/priceChange";
import { PERIOD_DAYS, type PeriodDays } from "@/lib/periods";
import type { Currency } from "@/i18n/config";
import { canChipIn, chipInsOn } from "@/lib/chipIn";
import PanelTitle from "../PanelTitle";
import ChipInCard from "./ChipInCard";
import CheckoutForm from "./CheckoutForm";
import AutoRenewButton from "./AutoRenewButton";
import { paysafecardEnabled } from "@/lib/cashbill";
import { panelTitle } from "@/lib/panelTitle";

const HOUR = 60 * 60 * 1000;

export const generateMetadata = panelTitle((t) => t.billing.title);

export default async function BillingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ plan?: string; kod?: string; dni?: string }> }) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const server = await getOwnedServer(id, session.user.id);
  if (!server) notFound();

  const [t, { locale, currency }] = await Promise.all([getMessages(), getPreferences()]);
  const b = t.billing;
  const christmas = server.status === "AWAITING_PAYMENT" && isChristmasCode(server.promoCode ?? "");
  const now = new Date();
  const activePaid = server.plan !== "FREE" && server.paidUntil && server.paidUntil > now;
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw" });
  // The start offer (startOffer.ts) takes a first payment's discount off at checkout.
  const offerEnds = activePaid ? null : await startOfferEnds(session.user.id, now);
  // The renewal code from the reminder (renewCode.ts): paid servers get a code field, filled in from ?kod= or with their own code.
  const code = server.plan !== "FREE" && server.status !== "AWAITING_PAYMENT" ? activeRenewCode(server, now) : null;
  const codeField = server.plan === "FREE" || server.status === "AWAITING_PAYMENT" ? null : (query.kod?.slice(0, 40) ?? code?.code ?? "");

  // The same order as in startCheckout (billing.ts), so the total here is what checkout takes.
  const firstPayment = server.status === "AWAITING_PAYMENT";
  const sale = blackFridayOn()
    ? { percent: BLACK_FRIDAY_DISCOUNT, note: format(t.blackFriday.note, { percent: BLACK_FRIDAY_DISCOUNT }), first: true }
    : firstPayment && server.creatorId
      ? { percent: CREATOR_DISCOUNT }
      : christmas
        ? { percent: CHRISTMAS_DISCOUNT, note: format(t.christmas.applied, { percent: CHRISTMAS_DISCOUNT }) }
        : firstPayment && isHalloweenCode(server.promoCode ?? "")
          ? { percent: HALLOWEEN_DISCOUNT }
          : offerEnds
            ? { percent: START_OFFER_DISCOUNT }
            : undefined;

  const status =
    server.plan === "FREE"
      ? { label: b.statuses.free, tone: "" }
      : server.status === "AWAITING_PAYMENT"
        ? { label: b.statuses.awaiting, tone: " bad" }
        : activePaid
          ? { label: b.statuses.active, tone: " ok" }
          : { label: b.statuses.suspended, tone: " bad" };
  const msLeft = activePaid ? server.paidUntil!.getTime() - now.getTime() : 0;
  const daysLeft = Math.floor(msLeft / (24 * HOUR));
  const left = msLeft >= 24 * HOUR ? format(b.left[new Intl.PluralRules(locale).select(daysLeft) as keyof typeof b.left] ?? b.left.other, { n: daysLeft }) : format(b.leftHours, { n: Math.max(1, Math.floor(msLeft / HOUR)) });

  // What the next automatic charge will be, in the currency the card paid in.
  const renewCurrency = (server.renewCurrency ?? currency) as Currency;
  const renewDays = (PERIOD_DAYS as readonly number[]).includes(server.renewDays ?? 0) ? (server.renewDays as PeriodDays) : 30;
  const renewal =
    server.plan !== "FREE" && server.renewCard
      ? {
          on: server.autoRenew,
          text: server.autoRenew
            ? format(b.autoRenewOn, {
                card: server.renewCardLabel ?? "",
                days: renewDays,
                amount: formatPrice(renewalPriceFor(server, server.plan, renewDays, renewCurrency, serverAddons(server)), renewCurrency, locale),
                date: server.paidUntil ? dateTime.format(new Date(server.paidUntil.getTime() - RENEW_BEFORE_MS)) : "",
              })
            : format(b.autoRenewOff, { card: server.renewCardLabel ?? "" }),
        }
      : null;

  return (
    <div className="wide-form stack">
      <PanelTitle page="billing">{b.title}</PanelTitle>

      <section className="card stack">
        <h2 className="card-title">
          <CalendarClock size={18} aria-hidden /> {t.plans[server.plan]}
        </h2>
        <dl className="plan-status">
          <dt>{b.status}</dt>
          <dd>
            <span className={`chip${status.tone}`}>{status.label}</span>
          </dd>
          {server.plan !== "FREE" && server.paidUntil && (
            <>
              <dt>{b.expires}</dt>
              <dd>
                {dateTime.format(server.paidUntil)}
                {activePaid && <span className="muted"> ({left})</span>}
              </dd>
            </>
          )}
        </dl>
        <Link className="small" href={`/dashboard/servers/${server.id}/historia?co=platnosci`}>{t.ownHistory.payments}</Link>
      </section>

      {canUpgrade(server, now) && (
        <section className="card row">
          <span className="stack-tight">
            <strong>{b.upgradeTitle}</strong>
            <span className="muted small">{b.upgradeHint}</span>
          </span>
          <Link className="button" href={`/dashboard/servers/${server.id}/upgrade`}>
            <ArrowUpCircle size={16} aria-hidden /> {t.upgrade.title}
          </Link>
        </section>
      )}

      {server.plan !== "FREE" && (
        <section className="card row">
          <span className="stack-tight">
            <strong className="card-title">
              <RefreshCw size={16} aria-hidden /> {b.autoRenewTitle}
            </strong>
            <span className="muted small">{renewal?.text ?? b.autoRenewNone}</span>
          </span>
          {renewal && <AutoRenewButton serverId={server.id} on={!renewal.on} label={renewal.on ? b.turnOff : b.turnOn} />}
        </section>
      )}

      {chipInsOn() && canChipIn(server) && <ChipInCard server={server} locale={locale} all={t} />}

      {code && (
        <p className="notice success">
          {format(b.renewCodeText, {
            n: RENEW_CODE_DISCOUNT,
            code: code.code,
            until: dateTime.format(code.until),
          })}
        </p>
      )}

      {offerEnds && !christmas && !blackFridayOn() && (
        <p className="notice success">
          {format(t.startOffer.billing, {
            n: START_OFFER_DISCOUNT,
            date: offerEnds.toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }),
          })}
        </p>
      )}

      <CheckoutForm
        cashbill={paysafecardEnabled(currency)}
        autoRenew={server.autoRenew}
        serverId={server.id}
        plans={planOptions(t, currency, (p) => p !== "FREE")}
        // ?plan= comes from a "needs more space" link, e.g. on the Worlds page.
        defaultPlan={plans.find((p) => p.id !== "FREE" && p.id === query.plan)?.id ?? (server.plan === "FREE" ? "STARTER" : server.plan)}
        // ?dni=7 comes from the queue window: a week of Starter to skip the wait.
        defaultDays={PERIOD_DAYS.find((d) => String(d) === query.dni)}
        note={activePaid ? `${b.extendNote} ${b.credit}` : undefined}
        current={activePaid ? server.plan : undefined}
        t={b}
        labels={{ plan: b.choosePlan, period: t.server.period }}
        errors={t.server.errors}
        legal={t.legal}
        money={{ locale, currency }}
        adminTest={server.adminTest && (await isAdmin(session.user.id))}
        renewCode={codeField}
        sale={sale}
        code={code ? { value: code.code, percent: RENEW_CODE_DISCOUNT } : undefined}
        paid={{ plan: server.plan, until: server.paidUntil?.getTime() ?? null, now: now.getTime() }}
        addons={{
          // The own domain is for Java addresses only.
          options: addonOptions(t, currency).filter((o) => addonFits(o.id, server.edition)),
          initial: serverAddons(server),
          labels: { title: t.paidAddons.pickTitle, hint: t.paidAddons.pickHint, price: t.paidAddons.price },
          // A renewal that keeps the domain it already has isn't asked again.
          domainCheck: serverAddons(server).includes("domain") ? undefined : t.paidAddons.domainCheck,
        }}
      />
    </div>
  );
}
