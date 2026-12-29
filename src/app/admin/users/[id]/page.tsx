import Link from "next/link";
import { MessageCircle, Plus } from "lucide-react";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getMessages, getPreferences } from "@/i18n/server";
import { liveStates, machineStats } from "../../data";
import { formats } from "../../format";
import PaymentTable from "../../PaymentTable";
import ServerTable from "../../ServerTable";
import TwoFactorOff from "./TwoFactorOff";
import ResetLink from "./ResetLink";
import { format } from "@/i18n/messages";
import { ADMIN_LINK_HOURS } from "@/lib/passwordReset";
import { membershipsOf } from "@/lib/access";
import { accountSummary } from "@/lib/accountDeletion";
import DeleteAccountForm from "@/components/DeleteAccountForm";
import { deleteAccountAdminAction } from "../../actions";

type Props = { params: Promise<{ id: string }> };

export default async function AdminUser({ params }: Props) {
  await requireAdmin();
  const { id } = await params;
  const user = await db.user.findUnique({
    where: { id },
    include: {
      servers: { orderBy: { createdAt: "desc" }, include: { owner: { select: { id: true, email: true } } } },
      payments: {
        orderBy: { createdAt: "desc" },
        include: { user: { select: { id: true, email: true } }, server: { select: { id: true, name: true } }, gift: { select: { code: true } }, mcoinOrder: { select: { nick: true, mcoins: true } } },
      },
    },
  });
  if (!user) notFound();
  const [all, { locale }, stats, summary, shared] = await Promise.all([
    getMessages(),
    getPreferences(),
    user.servers.length > 0 ? machineStats() : null,
    accountSummary(user.id),
    membershipsOf(user),
  ]);
  const td = all.accountDelete;
  const t = all.admin;
  const f = formats(locale);
  const paid = user.payments.filter((p) => p.status === "PAID");
  const paidLines = summary.paid.map(
    (s) => format(td.paidUntil, { name: s.name, plan: all.plans[s.plan], date: f.date(s.paidUntil!) }) + (s.autoRenew ? `, ${td.autoRenew}` : ""),
  );

  const details: [string, string][] = [
    [t.columns.joined, f.dateTime(user.createdAt)],
    [t.columns.language, user.locale.toUpperCase()],
    [t.termsAccepted, user.termsAcceptedAt ? f.dateTime(user.termsAcceptedAt) : "–"],
    [t.emailConfirmed, user.emailVerifiedAt ? f.dateTime(user.emailVerifiedAt) : t.emailNotConfirmed],
    [t.columns.paid, f.totals(paid) || "–"],
    ["ID", user.id],
  ];

  return (
    <>
      <Link className="back" href="/admin/users">← {t.nav.users}</Link>
      <header className="page-head">
        <h2 className="break">{user.email}</h2>
        <div className="row">
          {user.admin && <span className="chip">{t.adminChip}</span>}
          {user.deletedAt && <span className="chip">{td.deletedChip}</span>}
          <Link className="button secondary small" href={`/admin/support/${user.id}`}>
            <MessageCircle size={16} aria-hidden /> {all.support.admin.open}
          </Link>
        </div>
      </header>
      <section className="card stack tight">
        <dl className="details tight">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {user.deletedAt && <p className="notice warn">{format(td.deletedNote, { date: f.dateTime(user.deletedAt) })}</p>}
      {!user.deletedAt && (
        <div className="admin-actions">
          <section className="card stack">
            <h3>{t.createFor.title}</h3>
            <p className="muted small">{t.createFor.hint}</p>
            <div className="row">
              <Link className="button small" href={`/dashboard/new?dla=${user.id}`}>
                <Plus size={16} aria-hidden /> {t.createFor.open}
              </Link>
            </div>
          </section>
          <section className="card stack">
            <h3>{t.resetLink.title}</h3>
            <p className="muted small">{format(t.resetLink.hint, { hours: ADMIN_LINK_HOURS })}</p>
            <ResetLink userId={user.id} t={t.resetLink} />
          </section>
          {user.totpEnabledAt && !user.admin && (
            <section className="card stack">
              <h3>{all.twoFactor.title}</h3>
              <p className="muted small">{all.twoFactor.adminHint}</p>
              <TwoFactorOff userId={user.id} t={all.twoFactor} />
            </section>
          )}
        </div>
      )}
      <section className="stack">
        <h3>{t.nav.servers}</h3>
        <ServerTable rows={user.servers} live={liveStates(user.servers, stats)} all={all} f={f} showOwner={false} />
      </section>
      <section className="stack">
        <h3>{all.access.dashboardTitle}</h3>
        {shared.length === 0 ? (
          <p className="muted">{format(t.sharedNone, { email: user.email })}</p>
        ) : (
          <ul className="friend-list stack tight">
            {shared.map((m) => (
              <li key={m.id} className="card stack tight">
                <span className="row">
                  <Link href={`/admin/servers/${m.server.id}`}>{m.server.name}</Link>
                  <span className={m.userId ? "chip ok" : "chip bad"}>{m.userId ? t.sharedJoined : t.sharedWaiting}</span>
                </span>
                <span className="muted small break">
                  {t.columns.owner}: <Link href={`/admin/users/${m.server.owner.id}`}>{m.server.owner.email}</Link>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="stack">
        <h3>{t.payments}</h3>
        <PaymentTable rows={user.payments} all={all} f={f} showUser={false} />
      </section>
      {!user.deletedAt && !user.admin && (
        <details className="fold danger-zone">
          <summary>{td.title}</summary>
          <div className="fold-body stack tight">
          <p className="muted">{td.adminHint}</p>
          <DeleteAccountForm
            action={deleteAccountAdminAction.bind(null, user.id)}
            email={user.email}
            servers={summary.servers}
            paidLines={paidLines}
            needsPassword={false}
            t={td}
          />
          </div>
        </details>
      )}
    </>
  );
}
