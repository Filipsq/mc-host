import Link from "next/link";
import { Gift, KeyRound, MessageCircle, Plus, Shield } from "lucide-react";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { googleEnabled } from "@/lib/googleAuth";
import { db } from "@/lib/db";
import { isAdminAccount } from "@/lib/admin";
import { pendingInvites } from "@/lib/emailVerify";
import VerifyBanner from "./verify/VerifyBanner";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { addressLabel, getLiveState, type LiveState } from "@/lib/servers";
import { getMetrics } from "@/lib/agent";
import CopyButton from "@/components/CopyButton";
import QRCode from "qrcode";
import { deletionDate } from "@/lib/billing";
import { sharedServers } from "@/lib/access";
import ServerIcon from "@/components/ServerIcon";
import { serverIcon } from "@/lib/serverIcon";
import { GAME_ICONS } from "@/components/gameIcons";
import { offeredGames } from "@/lib/games";
import { halloweenOn } from "@/lib/halloween";
import { REFERRAL_DAYS } from "@/lib/referrals";
import { pushPublicKey } from "@/lib/push";
import AppInstall from "@/components/AppInstall";
import TestPaymentNotice from "@/components/TestPaymentNotice";
import { REVIEW_NAME_MAX, REVIEW_TEXT_MAX, shouldAskReview, unseenReviewReply } from "@/lib/reviews";
import ReviewAsk from "./ReviewAsk";
import ReviewReply from "./ReviewReply";
import { panelTitle } from "@/lib/panelTitle";

export const generateMetadata = panelTitle((t) => t.dashboard.title);

type Props = { searchParams: Promise<{ haslo?: string }> };

export default async function DashboardPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");

  const [all, servers, shared, { haslo }, admin, me, { locale }, askReview, reviewReply] = await Promise.all([
    getMessages(),
    db.server.findMany({
      where: { ownerId: session.user.id },
      orderBy: { createdAt: "desc" },
    }),
    sharedServers(session.user.id),
    searchParams,
    isAdminAccount(session.user.id),
    db.user.findUnique({ where: { id: session.user.id }, select: { bonusDays: true, email: true, emailVerifiedAt: true } }),
    getPreferences(),
    shouldAskReview(session.user.id),
    unseenReviewReply(session.user.id),
  ]);
  const [states, sharedStates, icons] = await Promise.all([
    Promise.all(servers.map((s) => getLiveState(s))),
    Promise.all(shared.map((s) => getLiveState(s))),
    Promise.all([...servers, ...shared].map(async (s) => [s.id, await serverIcon(s)] as const)).then((list) => new Map(list)),
  ]);
  // Players on the servers that are up right now (a slow or missing answer just leaves the count out).
  const playersOn = (list: { id: string }[], live: LiveState[]) =>
    Promise.all(list.map((s, i) => (live[i] === "online" ? getMetrics(s.id, "hour").then((m) => m.online ?? m.players.length).catch(() => null) : null)));
  const [players, sharedPlayers] = await Promise.all([playersOn(servers, states), playersOn(shared, sharedStates)]);
  const t = all.dashboard;
  // Friends' invitations wait for an unconfirmed address (src/lib/emailVerify.ts).
  const unconfirmed = !!me && !me.emailVerifiedAt;
  const waiting = unconfirmed ? await pendingInvites(me.email) : 0;
  // The panel's address as a code a phone camera can open (for the app card on a computer).
  const qr = await QRCode.toString(`${process.env.APP_URL ?? "https://mchosting.pl"}/dashboard`, {
    type: "svg",
    margin: 1,
    color: { dark: "#0b0f14", light: "#ffffff" },
  }).catch(() => undefined);
  const dayMonth = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "Europe/Warsaw" });
  const now = new Date();

  // One server on the list: the whole card opens its panel; the address can be copied without going in.
  const card = (s: (typeof servers)[number], live: LiveState, online: number | null, owner?: string) => {
    const address = addressLabel(s);
    // Own servers that need paying say so here, with the way to it, before the server stops or is deleted.
    const own = !owner && s.plan !== "FREE" && !s.deleteAt;
    const kept = own && s.status === "SUSPENDED" ? deletionDate(s, now) : null;
    const ending = own && !s.autoRenew && s.paidUntil && s.paidUntil > now && s.paidUntil.getTime() - now.getTime() < 7 * 24 * 60 * 60 * 1000;
    const due = kept
      ? { text: format(t.keptUntil, { date: dayMonth.format(kept) }), button: t.pay }
      : own && s.status === "AWAITING_PAYMENT"
        ? { text: t.awaitingPayment, button: t.pay }
        : ending
          ? { text: format(t.endsOn, { date: dayMonth.format(s.paidUntil!) }), button: t.extend }
          : null;
    const meta = [
      online !== null && format(t.playersOnline, { n: online }),
      s.deleteAt && format(t.deletedOn, { date: dayMonth.format(s.deleteAt) }),
      !due && !s.deleteAt && s.plan !== "FREE" && s.paidUntil && s.paidUntil > now && format(all.billing.paidUntil, { date: dayMonth.format(s.paidUntil) }),
      owner && format(all.access.ownerLabel, { email: owner }),
    ].filter(Boolean);
    return (
      <li key={s.id} className="server-card">
        <Link href={`/dashboard/servers/${s.id}`} className="server-link">
          <span className="server-card-icon">
            <ServerIcon id={s.id} edition={s.edition} icon={icons.get(s.id) ?? null} size={40} />
          </span>
          <span className="server-main">
            <strong>{s.name}</strong>
            <span className="mono">{address}</span>
            {meta.length > 0 && <span className="server-meta">{meta.join(" · ")}</span>}
            {due && <span className="server-due">{due.text}</span>}
          </span>
          <span className="server-side">
            <span className="chip">{all.plans[s.plan]} · {s.memoryMb / 1024} GB</span>
            <span className={`badge ${live}`}>{all.server.live[live]}</span>
          </span>
        </Link>
        <span className="server-card-copy">
          {due && <Link className="button" href={`/dashboard/servers/${s.id}/billing`}>{due.button}</Link>}
          <CopyButton text={address} label={t.copyAddress} copiedLabel={all.server.copied} />
        </span>
      </li>
    );
  };

  const friends = shared.length > 0 && (
    <section className="stack">
      <h2>{all.access.dashboardTitle}</h2>
      <ul className="server-list">{shared.map((s, i) => card(s, sharedStates[i], sharedPlayers[i], s.owner.email))}</ul>
    </section>
  );

  return (
    <main className="stack">
      <header className="page-head">
        <div>
          <h1>{t.title}</h1>
          <p className="muted">
            {format(t.signedInAs, { email: session.user.email ?? "" })} ·{" "}
            <Link href="/dashboard/haslo"><KeyRound size={14} aria-hidden /> {all.auth.securityTitle}</Link>
          </p>
        </div>
        <div className="row">
          {admin && <Link className="button secondary" href="/admin"><Shield size={18} aria-hidden /> {all.admin.title}</Link>}
          <Link className="button secondary" href="/dashboard/support"><MessageCircle size={18} aria-hidden /> {all.support.dashboardButton}</Link>
          <Link className="button" href="/dashboard/new"><Plus size={18} aria-hidden /> {t.createServer}</Link>
        </div>
      </header>
      {haslo === "zmienione" && <p className="notice success">{t.passwordChanged}</p>}
      {unconfirmed && <VerifyBanner t={all.emailVerify} email={me.email} count={waiting} google={googleEnabled} />}
      <TestPaymentNotice userId={session.user.id} all={all} locale={locale} />
      {reviewReply && <ReviewReply t={all.reviews} review={reviewReply} />}
      {/* Here for a friend's server: that one comes first, and an own server is only offered below. */}
      {servers.length === 0 && friends}
      {servers.length === 0 && friends ? (
        <div className="card row">
          <span className="stack-tight">
            <strong>{t.ownToo}</strong>
            <span className="muted small">{t.emptyHint}</span>
          </span>
          <Link className="button secondary" href="/dashboard/new"><Plus size={18} aria-hidden /> {t.createServer}</Link>
        </div>
      ) : servers.length === 0 ? (
        <div className="card stack empty">
          <span className="empty-art">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/island.svg" alt="" width={220} height={204} />
          </span>
          <h2>{t.empty}</h2>
          <p className="muted">{t.emptyHint}</p>
          <Link className="button large" href="/dashboard/new"><Plus size={18} aria-hidden /> {t.createServer}</Link>
          <p className="muted small">{t.emptyGames}</p>
          <ul className="empty-games">
            {offeredGames(halloweenOn()).map((g) => {
              const Icon = GAME_ICONS[g.id];
              return (
                <li key={g.id}>
                  <Link className="chip" href={`/dashboard/new?game=${g.id}`}>
                    <Icon size={15} aria-hidden /> {all.server.games[g.id]}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <ul className="server-list">{servers.map((s, i) => card(s, states[i], players[i]))}</ul>
      )}
      {servers.length > 0 && friends}
      {askReview && <ReviewAsk t={all.reviews} textMax={REVIEW_TEXT_MAX} nameMax={REVIEW_NAME_MAX} />}
      <div className="card row invite-card">
        <span className="row invite-days">
          <Gift size={24} aria-hidden />
          <span className="stack-tight">
            <strong>{format(all.referrals.dashboardCard, { days: REFERRAL_DAYS })}</strong>
            {!!me?.bonusDays && <span className="muted small">{format(all.referrals.dashboardDays, { days: me.bonusDays })}</span>}
          </span>
        </span>
        <Link className="button secondary" href="/dashboard/invite">{all.referrals.nav}</Link>
      </div>
      <AppInstall labels={all.app} pushKey={pushPublicKey()} qr={qr} />
    </main>
  );
}
