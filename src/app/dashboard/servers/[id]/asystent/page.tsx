import { notFound, redirect } from "next/navigation";
import { Sparkles } from "lucide-react";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { aiEnabled } from "@/lib/ai";
import type { Currency } from "@/i18n/config";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { getOwnedServer } from "@/lib/servers";
import { formatPrice } from "@/lib/plans";
import { isMinecraft } from "@/lib/otherGames";
import { paysafecardEnabled } from "@/lib/cashbill";
import {
  ASSISTANT_DAYS,
  ASSISTANT_LEVELS,
  ASSISTANT_TOPUPS,
  assistantLevel,
  assistantPaid,
  assistantReady,
  creditPercent,
  jobsFor,
  levelsToBuy,
  type Brain,
} from "@/lib/assistant";
import { isWorking } from "@/lib/assistantWork";
import AssistantChat from "./AssistantChat";
import BuyAssistantForm, { type BuyOption, type BuyProps } from "./BuyAssistantForm";
import AutoRefresh from "@/components/AutoRefresh";

const LOW_PERCENT = 20; // from here on the page says the limit is running out

// The AI assistant (src/lib/assistant.ts): what it does and its levels to buy,
// then the days and limit left, the chat with a microphone, top-ups, changing
// the level, and how it all works in plain words.
export default async function AssistantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ payment?: string }>;
}) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, { payment }] = await Promise.all([params, searchParams]);
  const server = await getOwnedServer(id, session.user.id);
  if (!server || !aiEnabled() || !isMinecraft(server.edition)) notFound();

  const [all, { locale, currency }] = await Promise.all([getMessages(), getPreferences()]);
  const t = all.assistant;
  const paid = assistantPaid(server);
  const ready = assistantReady(server);
  const adminTest = server.adminTest && (await isAdmin(session.user.id));
  const [history, lastOrder] = await Promise.all([
    paid ? db.aiMessage.findMany({ where: { serverId: server.id }, orderBy: { createdAt: "desc" }, take: 60 }).then((m) => m.reverse()) : [],
    // Back from paying: whether that order is confirmed yet.
    payment === "success"
      ? db.payment.findFirst({ where: { serverId: server.id, OR: [{ aiDays: { gt: 0 } }, { aiCreditUsd: { gt: 0 } }] }, orderBy: { createdAt: "desc" }, select: { status: true } })
      : null,
  ]);
  const date = (d: Date) => new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(d);
  const price = (p: Record<Currency, number>) => formatPrice(p[currency], currency, locale);
  const percent = creditPercent(server);
  const level = assistantLevel(server.aiLevel);
  const levelName = t.levels[level.id].name;
  // Not confirmed yet: this page waits for it.
  const waiting = payment === "success" && (!paid || lastOrder?.status === "PENDING");
  const low = ready && percent <= LOW_PERCENT;

  /** What a budget is enough for at a level: small requests in its cheapest mode, scripts in its best one. */
  const enough = (text: string, usd: number, brains: readonly Brain[]) => {
    const best = brains[brains.length - 1];
    const count = { small: jobsFor(usd, brains[0]).small, script: jobsFor(usd, best).script };
    return format(text, { jobs: format(brains.length > 1 ? t.jobsModes : t.jobs, { ...count, fast: t.brains[brains[0]].name, mode: t.brains[best].name }) });
  };
  const levelOptions: BuyOption[] = levelsToBuy(server).map((l) => {
    const times = Math.floor(l.creditUsd / ASSISTANT_LEVELS[0].creditUsd);
    return {
      value: l.id,
      name: format(t.levelName, { level: t.levels[l.id].name }),
      price: price(l.price),
      lines: [
        t.levels[l.id].for,
        format(l.brains.length > 1 ? t.modes : t.mode, { list: l.brains.map((b) => t.brains[b].name).join(", ") }),
        ...(times > 1 ? [format(t.limitTimes, { n: times })] : []),
        enough(t.enoughFor, l.creditUsd, l.brains),
      ],
    };
  });
  const topupOptions: BuyOption[] = ASSISTANT_TOPUPS.map((p) => ({
    value: `topup:${p.id}`,
    name: format(t.topupMore, { percent: Math.round((p.creditUsd / level.creditUsd) * 20) * 5 }),
    price: price(p.price),
    lines: [enough(t.enoughFor, p.creditUsd, level.brains)],
  }));
  const buy: BuyProps = { serverId: server.id, billing: all.billing, legal: all.legal, errors: all.server.errors, cashbill: paysafecardEnabled(currency), adminTest };
  const topup = (
    <section className="card stack" id="doladuj">
      <h3>{t.topupTitle}</h3>
      <BuyAssistantForm {...buy} options={topupOptions} selected={topupOptions[0].value} note={t.topupNote} button={t.topupBuy} />
    </section>
  );

  return (
    <div className="wide-form stack">
      <header className="stack-tight">
        <h2>
          <Sparkles size={20} aria-hidden /> {t.title}
        </h2>
        <p className="muted">{t.intro}</p>
      </header>

      {waiting && (
        <>
          <p className="notice" role="status">{!paid && server.aiTask ? t.waitingPayment : t.paymentWait}</p>
          <AutoRefresh />
        </>
      )}
      {payment === "success" && !waiting && <p className="notice success" role="status">{t.paymentDone}</p>}
      {!waiting && !paid && server.aiTask && <p className="notice">{t.taskWaiting}</p>}

      {paid && (
        <section className="card stack-tight">
          <p className="row">
            <span>{format(t.paidUntil, { level: levelName, date: date(server.aiUntil!) })}</span>
            <span className="muted">{format(t.creditLeft, { percent })}</span>
          </p>
          <div className={`meter ${low ? "mid" : ""}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t.creditLabel}>
            <span style={{ width: `${percent}%` }} />
          </div>
          {ready && <p className="muted small">{enough(t.leftFor, server.aiCreditUsd, level.brains)}</p>}
          {low && (
            <p className="notice">
              {t.limitLow} <a href="#doladuj">{t.limitLowLink}</a>
            </p>
          )}
          {!ready && !waiting && <p className="notice">{t.creditEmpty}</p>}
        </section>
      )}

      {paid && !ready && !waiting && topup}

      {paid && (
        <AssistantChat
          serverId={server.id}
          ready={ready}
          locale={locale}
          initial={history.map((m) => ({ id: m.id, role: m.role === "assistant" ? "assistant" : "user", text: m.text, steps: m.steps, usedPercent: m.usedPercent }))}
          working={isWorking(server.id)}
          task={ready && server.aiTask ? server.aiTask : undefined}
          brains={level.brains}
          names={t.brains}
          t={t.chat}
        />
      )}

      {!waiting && !paid && (
        <section className="card stack">
          <ul className="stack-tight assistant-can">
            {t.can.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <h3>{format(t.buyTitle, { days: ASSISTANT_DAYS })}</h3>
          <BuyAssistantForm {...buy} options={levelOptions} selected={levelOptions[0].value} note={t.buyNote} button={t.buy} />
        </section>
      )}

      {ready && !waiting && topup}
      {paid && !waiting && (
        <details className="fold">
          <summary>{t.extendTitle}</summary>
          <div className="fold-body">
            <BuyAssistantForm {...buy} options={levelOptions} selected={levelOptions[0].value} note={format(t.extendNote, { days: ASSISTANT_DAYS })} button={t.buy} />
          </div>
        </details>
      )}

      <section className="stack-tight">
        <h3>{t.howTitle}</h3>
        {t.how.map(({ q, a }) => (
          <details key={q} className="fold">
            <summary>{q}</summary>
            <div className="fold-body">
              <p>{a}</p>
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}
