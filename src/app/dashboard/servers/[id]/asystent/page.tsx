import { notFound, redirect } from "next/navigation";
import { Sparkles } from "lucide-react";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { aiEnabled } from "@/lib/ai";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { getOwnedServer } from "@/lib/servers";
import { formatPrice } from "@/lib/plans";
import { isMinecraft } from "@/lib/otherGames";
import { paysafecardEnabled } from "@/lib/cashbill";
import { ASSISTANT_DAYS, ASSISTANT_PRICE, assistantPaid, assistantReady, creditPercent } from "@/lib/assistant";
import { isWorking } from "@/lib/assistantWork";
import AssistantChat from "./AssistantChat";
import BuyAssistantForm from "./BuyAssistantForm";
import AutoRefresh from "@/components/AutoRefresh";

// The AI assistant (src/lib/assistant.ts): what it does and buying it, then the
// chat with a microphone, the days left and how much of its budget is left.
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
  const history = paid ? await db.aiMessage.findMany({ where: { serverId: server.id }, orderBy: { createdAt: "desc" }, take: 60 }).then((m) => m.reverse()) : [];
  const date = (d: Date) => new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(d);
  const percent = creditPercent(server);
  // Back from paying for "Utwórz z AI" before the payment is confirmed: wait for it here.
  const waiting = payment === "success" && !paid;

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
          <p className="notice" role="status">{t.waitingPayment}</p>
          <AutoRefresh />
        </>
      )}
      {!waiting && !paid && server.aiTask && <p className="notice">{t.taskWaiting}</p>}

      {paid && (
        <section className="card stack-tight">
          <p className="row">
            <span>{format(t.paidUntil, { date: date(server.aiUntil!) })}</span>
            <span className="muted">{format(t.creditLeft, { percent })}</span>
          </p>
          <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t.creditLabel}>
            <span style={{ width: `${percent}%` }} />
          </div>
          {!ready && <p className="notice">{t.creditEmpty}</p>}
        </section>
      )}

      {paid && (
        <AssistantChat
          serverId={server.id}
          ready={ready}
          locale={locale}
          initial={history.map((m) => ({ id: m.id, role: m.role === "assistant" ? "assistant" : "user", text: m.text, steps: m.steps }))}
          working={isWorking(server.id)}
          task={ready && server.aiTask ? server.aiTask : undefined}
          t={t.chat}
        />
      )}

      {!waiting && (!ready || !paid) && (
        <section className="card stack">
          {!paid && (
            <ul className="stack-tight assistant-can">
              {t.can.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <BuyAssistantForm
            serverId={server.id}
            price={formatPrice(ASSISTANT_PRICE[currency], currency, locale)}
            days={ASSISTANT_DAYS}
            again={paid}
            t={t}
            billing={all.billing}
            legal={all.legal}
            errors={all.server.errors}
            cashbill={paysafecardEnabled(currency)}
            adminTest={adminTest}
          />
        </section>
      )}
    </div>
  );
}
