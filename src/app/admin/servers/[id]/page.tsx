import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getServerState, AgentError } from "@/lib/agent";
import { addressLabel, javaHost, liveStateFrom } from "@/lib/servers";
import { isServerKind } from "@/lib/modpacks";
import { diskLimitMb } from "@/lib/disk";
import { getMessages, getPreferences } from "@/i18n/server";
import { formats } from "../../format";
import { format } from "@/i18n/messages";
import { EDITION_NAMES } from "@/lib/editions";
import PaymentTable from "../../PaymentTable";
import { AddonsForm, AiLimitForm, DeleteButton, DeployKeyForm, GiftForm, MainAddressForm, MoveForm, PlanChangeForm, SlotsForm, TestCopyForm } from "./AdminServerActions";
import { creditPercent } from "@/lib/assistant";
import { nodes } from "@/lib/nodes";
import { plans } from "@/lib/plans";
import { ADDONS, MAIN_ADDRESS, addonFits, backupsFor, hasMainAddress } from "@/lib/addons";
import CopyForClaude from "@/components/CopyForClaude";
import { HistoryList } from "../../ServerInfoCards";
import { serverHistory } from "@/lib/serverEvents";
import { canTestCopy } from "@/lib/testCopy";

type Props = { params: Promise<{ id: string }> };

export default async function AdminServer({ params }: Props) {
  const session = await requireAdmin();
  const { id } = await params;
  const server = await db.server.findUnique({
    where: { id },
    include: {
      owner: { select: { id: true, email: true } },
      testCopyOf: { select: { id: true, name: true } },
      testCopy: { select: { id: true, name: true, testCopyAt: true, testCopyUnfinished: true } },
      members: { orderBy: { createdAt: "asc" }, select: { email: true, userId: true } },
      payments: {
        orderBy: { createdAt: "desc" },
        include: { user: { select: { id: true, email: true } }, server: { select: { id: true, name: true } } },
      },
    },
  });
  if (!server) notFound();

  const [all, { locale }, history, state] = await Promise.all([
    getMessages(),
    getPreferences(),
    serverHistory(server.id, 60),
    server.status === "AWAITING_PAYMENT" || server.status === "SUSPENDED"
      ? ("unknown" as const)
      : getServerState(server.id).catch((err) => (err instanceof AgentError && err.status === 404 ? ("missing" as const) : ("unknown" as const))),
  ]);
  const t = all.admin;
  const f = formats(locale);
  const live = liveStateFrom(server, state);
  const kind = server.edition === "JAVA" && isServerKind(server.kind) ? server.kind : null;

  const otherNodes = nodes()
    .filter((n) => n.id !== server.node && (n.memoryLimitMb <= 0 || server.memoryMb <= n.memoryLimitMb))
    .map((n) => ({ id: n.id, label: n.memoryLimitMb > 0 ? `${n.id} (${f.gb(n.memoryLimitMb)})` : n.id }));

  const details: [string, React.ReactNode][] = [
    [t.columns.owner, <Link key="o" href={`/admin/users/${server.owner.id}`}>{server.owner.email}</Link>],
    [
      all.access.title,
      server.members.length === 0
        ? "–"
        : server.members.map((m, i) => (
            <span key={m.email}>
              {i > 0 && ", "}
              {m.userId ? <Link href={`/admin/users/${m.userId}`}>{m.email}</Link> : `${m.email} (${all.access.waiting})`}
            </span>
          )),
    ],
    [t.address, <span key="a" className="mono">{addressLabel(server)}</span>],
    [t.columns.type, [EDITION_NAMES[server.edition], kind && kind !== "vanilla" && (kind === "modpack" ? (server.modpackTitle ?? server.modpack) : all.server.kinds[kind])].filter(Boolean).join(" · ")],
    [t.version, server.modpackVersion ? `${server.version} (${server.modpackVersion})` : server.version],
    [t.columns.plan, `${all.plans[server.plan]} · ${f.gb(server.memoryMb)}${server.adminTest ? ` · ${t.testServer}` : ""}`],
    [t.columns.disk, typeof state === "object" && state.diskMb !== undefined ? `${f.size(state.diskMb)} / ${f.size(diskLimitMb(server))}` : "–"],
    [t.status, t.statuses[server.status]],
    [t.columns.paidUntil, server.plan !== "FREE" && server.paidUntil ? f.dateTime(server.paidUntil) : "–"],
    [t.reminderSent, server.reminderSentFor ? f.dateTime(server.reminderSentFor) : "–"],
    [t.columns.created, f.dateTime(server.createdAt)],
    ...(server.testCopyOf
      ? [[t.testCopy.copyOf, <Link key="t" href={`/admin/servers/${server.testCopyOf.id}`}>{server.testCopyOf.name}</Link>] as [string, React.ReactNode]]
      : []),
    ["ID", <span key="i" className="mono">{server.id}</span>],
    ["Port", server.port ?? "–"],
    [t.move.machine, <span key="n" className="mono">{server.node}</span>],
  ];

  return (
    <>
      <Link className="back" href="/admin/servers">← {t.nav.servers}</Link>
      <header className="page-head">
        <div className="row">
          <h2>{server.name}</h2>
          <span className={`badge ${live}`}>{all.server.live[live]}</span>
        </div>
        <div className="row">
          <Link className="button small" href={`/dashboard/servers/${server.id}`}>
            {t.openPanel}
          </Link>
          <CopyForClaude target={{ serverId: server.id }} t={t.copyForClaude} />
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

      <div className="admin-actions">
        {server.plan !== "FREE" && (
          <section className="card stack">
            <h3>{t.gift.title}</h3>
            <p className="muted small">{t.gift.hint}</p>
            <GiftForm id={server.id} t={t.gift} />
          </section>
        )}
        <section className="card stack">
          <h3>{t.planChange.title}</h3>
          <p className="muted small">{t.planChange.hint}</p>
          <PlanChangeForm
            id={server.id}
            name={server.name}
            current={server.plan}
            plans={plans.filter((p) => p.id !== "FREE").map((p) => ({ id: p.id, label: `${all.plans[p.id]} · ${f.gb(p.ramGb * 1024)}` }))}
            t={t.planChange}
          />
        </section>
        {server.plan !== "FREE" && (
          <section className="card stack">
            <h3>{t.addons.title}</h3>
            <p className="muted small">{t.addons.hint}</p>
            <AddonsForm
              id={server.id}
              addons={ADDONS.filter((a) => addonFits(a, server.edition)).map((a) => ({ id: a, on: server.addons.includes(a) }))}
              names={all.paidAddons.names}
              t={t.addons}
            />
          </section>
        )}
        {(server.edition === "JAVA" || server.edition === "BEDROCK") && (
          <section className="card stack">
            <h3>{t.slots.title}</h3>
            <p className="muted small">{t.slots.hint}</p>
            <SlotsForm id={server.id} slots={server.playerSlots} t={t.slots} />
          </section>
        )}
        <section className="card stack">
          <h3>{t.aiLimit.title}</h3>
          <p className="muted small">{t.aiLimit.hint}</p>
          {server.aiUntil && (
            <p className="small">{format(t.aiLimit.left, { percent: creditPercent(server), level: all.assistant.levels[server.aiLevel].name, date: f.dateTime(server.aiUntil) })}</p>
          )}
          <AiLimitForm id={server.id} t={t.aiLimit} />
        </section>
        {server.edition === "JAVA" && server.subdomain && (
          <section className="card stack">
            <h3>{format(t.mainAddress.title, { domain: MAIN_ADDRESS })}</h3>
            <p className="muted small">{format(t.mainAddress.hint, { domain: MAIN_ADDRESS, address: javaHost(server) })}</p>
            <MainAddressForm id={server.id} name={server.name} domain={MAIN_ADDRESS} on={hasMainAddress(server)} t={t.mainAddress} />
          </section>
        )}
        {canTestCopy(server, session.user.id) && (
          <section className="card stack">
            <h3>{t.testCopy.title}</h3>
            <p className="muted small">{t.testCopy.hint}</p>
            {server.testCopy && (
              <p className="small">
                <Link href={`/admin/servers/${server.testCopy.id}`}>{server.testCopy.name}</Link>
                {": "}
                {server.testCopy.testCopyAt && !server.testCopy.testCopyUnfinished ? format(t.testCopy.filled, { date: f.dateTime(server.testCopy.testCopyAt) }) : t.testCopy.unfinished}
              </p>
            )}
            <TestCopyForm id={server.id} exists={server.testCopy !== null} onlyBackup={backupsFor(server) === 1} t={t.testCopy} />
          </section>
        )}
        {server.edition === "JAVA" && (
          <section className="card stack">
            <h3>{t.deployKey.title}</h3>
            <p className="muted small">{t.deployKey.hint}</p>
            <DeployKeyForm id={server.id} hasKey={server.deployKeyHash !== null} t={t.deployKey} />
          </section>
        )}
        {otherNodes.length > 0 && server.status !== "AWAITING_PAYMENT" && (
          <section className="card stack">
            <h3>{t.move.title}</h3>
            <p className="muted small">{t.move.hint}</p>
            <MoveForm id={server.id} nodes={otherNodes} t={t.move} />
          </section>
        )}
      </div>

      <section className="stack" id="historia">
        <h3>{t.history.title}</h3>
        <HistoryList list={history} all={all} f={f} />
      </section>

      <section className="stack">
        <h3>{t.payments}</h3>
        <PaymentTable rows={server.payments} all={all} f={f} showServer={false} />
      </section>

      <details className="fold">
        <summary>{t.remove.title}</summary>
        <div className="fold-body stack tight">
          <p className="muted small">{t.remove.hint}</p>
          <DeleteButton id={server.id} name={server.name} t={t.remove} />
        </div>
      </details>
    </>
  );
}
