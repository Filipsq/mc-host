import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { CHAT_RATE, MAX_LENGTH, readChat, timeFormat } from "@/lib/support";
import SupportChat from "@/components/SupportChat";
import CopyForClaude from "@/components/CopyForClaude";
import ServerInfoCards, { SERVER_CARD_FIELDS, ServerInfoCardsLoading } from "../../ServerInfoCards";
import { formats } from "../../format";
import SettleButton from "../SettleButton";

type Props = { params: Promise<{ userId: string }> };

export default async function AdminChat({ params }: Props) {
  await requireAdmin();
  const { userId } = await params;
  const [all, { locale }, user] = await Promise.all([
    getMessages(),
    getPreferences(),
    db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        supportChat: { select: { staffUnread: true, waitingSince: true, botWaitingSince: true, lastMessageAt: true } },
        servers: { orderBy: { createdAt: "desc" }, select: SERVER_CARD_FIELDS },
      },
    }),
  ]);
  if (!user) notFound();
  const t = all.support;
  const state = await readChat(userId, "staff", locale);
  const info = user.supportChat;
  const last = state.messages.at(-1);

  return (
    <>
      <Link className="back" href="/admin/support">← {t.admin.title}</Link>
      <header className="page-head">
        <div className="stack-tight">
          <h2 className="break">{user.email}</h2>
          <p className="muted small">{t.admin.replyHint}</p>
        </div>
        <div className="row">
          {info?.waitingSince && (
            <span className="badge starting">{format(t.admin.waitingSince, { date: timeFormat(locale)(info.waitingSince) })}</span>
          )}
          {/* No admin had the last word: the chat waits, or the admin can say it should. */}
          {info && (info.waitingSince || (last && (!last.fromStaff || last.bot) && !info.botWaitingSince)) && (
            <SettleButton userId={user.id} waits={!!info.waitingSince} lastMessageAt={info.lastMessageAt} t={t.admin} />
          )}
          <CopyForClaude target={{ userId: user.id }} t={all.admin.copyForClaude} />
          <Link className="button secondary small" href={`/admin/users/${user.id}`}>{t.admin.profile}</Link>
        </div>
      </header>
      {/* The cards ask the machines; the chat mustn't wait for them. */}
      <Suspense fallback={<ServerInfoCardsLoading servers={user.servers} all={all} />}>
        <ServerInfoCards servers={user.servers} all={all} f={formats(locale)} />
      </Suspense>
      <SupportChat
        t={t}
        initial={state}
        chat={user.id}
        otherName={user.email}
        maxLength={MAX_LENGTH}
        rate={CHAT_RATE}
        hadUnread={(info?.staffUnread ?? 0) > 0}
      />
    </>
  );
}
