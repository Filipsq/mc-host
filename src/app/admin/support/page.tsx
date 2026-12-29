import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import AdminPagination from "../AdminPagination";
import { formats } from "../format";
import { timeFormat } from "@/lib/support";
import { botConfigured, botSwitches } from "@/lib/supportBotState";
import { setSupportBotAction } from "./actions";
import SettleButton from "./SettleButton";

const PAGE = 50;

const include = {
  user: { select: { email: true } },
  messages: {
    where: { deletedAt: null },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { body: true, fromStaff: true, bot: true, image: { select: { id: true } }, file: { select: { name: true } } },
  },
} satisfies Prisma.SupportChatInclude;

export default async function AdminSupport({ searchParams }: { searchParams: Promise<{ page?: string | string[] }> }) {
  await requireAdmin();
  const answered = { waitingSince: null };
  const count = await db.supportChat.count({ where: answered });
  const totalPages = Math.max(1, Math.ceil(count / PAGE));
  const page = Math.min(totalPages, Math.max(1, Math.floor(Number((await searchParams).page)) || 1));
  const [all, { locale }, waiting, rest, bot] = await Promise.all([
    getMessages(),
    getPreferences(),
    // Everyone who waits is on every page, above the rest, the longest wait first.
    db.supportChat.findMany({ where: { waitingSince: { not: null } }, orderBy: { waitingSince: "asc" }, include }),
    db.supportChat.findMany({ where: answered, orderBy: { lastMessageAt: "desc" }, skip: (page - 1) * PAGE, take: PAGE, include }),
    botSwitches(),
  ]);
  const configured = botConfigured();
  const t = all.support;
  const f = formats(locale);
  const when = timeFormat(locale);

  const row = (c: (typeof rest)[number]) => {
    const lastMsg = c.messages[0];
    return (
      <li key={c.userId}>
        <Link href={`/admin/support/${c.userId}`} className={c.staffUnread > 0 ? "unread" : undefined}>
          <span className="chat-list-main">
            <strong className="break">{c.user.email}</strong>
            <span className="chat-preview muted">
              {lastMsg ? `${lastMsg.bot ? `${t.admin.botMessage}: ` : lastMsg.fromStaff ? `${t.you}: ` : ""}${lastMsg.body || (lastMsg.image ? t.photo : lastMsg.file ? `📎 ${lastMsg.file.name}` : "")}` : ""}
            </span>
          </span>
          <span className="chat-list-side">
            {c.waitingSince ? (
              <span className="badge starting nowrap">{format(t.admin.waitingSince, { date: when(c.waitingSince) })}</span>
            ) : (
              <span className="muted small nowrap">{f.dateTime(c.lastMessageAt)}</span>
            )}
            {c.staffUnread > 0 && <span className="count-badge">{c.staffUnread}</span>}
          </span>
        </Link>
        {/* "Jednak czeka" where the user had the last word. Where the bot had it, it's on the chat's own page. */}
        {(c.waitingSince || (lastMsg && !lastMsg.fromStaff && !c.botWaitingSince)) && (
          <SettleButton userId={c.userId} waits={!!c.waitingSince} lastMessageAt={c.lastMessageAt} t={t.admin} />
        )}
      </li>
    );
  };

  return (
    <>
      <header className="stack-tight">
        <h2>{t.admin.title}</h2>
        <p className="muted">{waiting.length > 0 ? format(t.admin.waitingCount, { n: waiting.length }) : t.admin.allAnswered}</p>
      </header>
      <div className="support-layout">
        <div className="stack-tight">
          {waiting.length > 0 && <ul className="card flush chat-list">{waiting.map(row)}</ul>}
          {rest.length > 0 && <ul className="card flush chat-list">{rest.map(row)}</ul>}
          {waiting.length + rest.length === 0 && <p className="muted">{t.admin.none}</p>}
          {totalPages > 1 && (
            <AdminPagination
              page={page}
              totalPages={totalPages}
              info={format(t.admin.pageInfo, { page, total: totalPages, count })}
              link={(p) => `/admin/support?page=${p}`}
              t={all.admin}
            />
          )}
        </div>
      <aside className="card stack-tight bot-side">
        <strong>🤖 {t.admin.botTitle}</strong>
        {!configured ? (
          <p className="muted small">{t.admin.botNotConfigured}</p>
        ) : (
          (["whenOnline", "whenOffline"] as const).map((which) => (
            <form key={which} action={setSupportBotAction.bind(null, which, !bot[which])} className="bot-switch">
              <span className="small">{which === "whenOnline" ? t.admin.botWhenOnline : t.admin.botWhenOffline}</span>
              <button type="submit" className={`small${bot[which] ? "" : " secondary"}`} aria-pressed={bot[which]}>
                {bot[which] ? t.admin.botOn : t.admin.botOff}
              </button>
            </form>
          ))
        )}
        <Link className="small" href="/admin/support/raport">📊 {t.admin.botReport}</Link>
      </aside>
      </div>
    </>
  );
}
