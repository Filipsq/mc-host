import "server-only";
import { db } from "./db";
import { getHost } from "./agent";
import { nodes } from "./nodes";
import { sendPush } from "./push";
import { buttonMail, sendMail } from "./mail";
import { siteUrl } from "./site";
import { BRAND_NAME } from "./brand";
import { format, messages, type Messages } from "@/i18n/messages";
import { defaultLocale, isLocale } from "@/i18n/config";

// Tells the admins, by phone notification and email, that something needs them.
// A payment for a deleted server (tellLostPayment), or a game machine: it stopped answering, its disk is filling up, or backups no longer fit.
// Runs with the billing job, every five minutes; AdminAlert remembers what was
// said, so each problem is told once and again after a day if it goes on.

const MINUTE = 60_000;
// One missed answer is often just an update or a restart: told on the second.
const DOWN_AFTER_MS = 4 * MINUTE;
const REMIND_MS = 24 * 60 * MINUTE;
// Backups stop with less than a tenth of the disk free (agent/backup.go), so warn before that.
const DISK_LOW = 0.15;
const DISK_OK = 0.18; // over only from here, so a disk right at the limit doesn't warn again and again

type Kind = "down" | "up" | "disk" | "backup" | "payment";

export async function checkMachines(now = new Date()): Promise<void> {
  const all = nodes();
  const known = new Map((await db.adminAlert.findMany()).map((a) => [a.key, a]));
  const hosts = await Promise.all(all.map((node) => getHost(node)));

  for (const [i, { id: node }] of all.entries()) {
    const host = hosts[i];
    const down = known.get(`down:${node}`);
    if (!host) {
      const minutes = minutesSince(down?.since ?? now, now);
      await raise("down", node, { minutes }, DOWN_AFTER_MS);
      continue; // its disk is unknown: what was said about it stays
    }
    if (down) {
      await db.adminAlert.deleteMany({ where: { key: down.key } });
      if (down.notifiedAt) await tellAdmins("up", { node, minutes: minutesSince(down.since, now) });
    }

    const free = host.diskTotalMb > 0 ? host.diskFreeMb / host.diskTotalMb : 1;
    if (free < DISK_LOW) {
      await raise("disk", node, { free: gb(host.diskFreeMb), total: gb(host.diskTotalMb), percent: Math.floor(free * 100) });
    } else if (free >= DISK_OK) await clear("disk", node);

    if (host.backupsSkipped) await raise("backup", node, { n: host.backupsSkipped });
    else await clear("backup", node);
  }

  // Machines taken out of NODES.
  const gone = [...known.keys()].filter((key) => !all.some((n) => key.endsWith(`:${n.id}`)));
  if (gone.length > 0) await db.adminAlert.deleteMany({ where: { key: { in: gone } } });

  async function raise(kind: Exclude<Kind, "up" | "payment">, node: string, vars: Record<string, string | number>, after = 0) {
    const key = `${kind}:${node}`;
    const before = known.get(key);
    if (!before) await db.adminAlert.create({ data: { key, since: now } });
    if (now.getTime() - (before?.since ?? now).getTime() < after) return;
    if (before?.notifiedAt && now.getTime() - before.notifiedAt.getTime() < REMIND_MS) return;
    await db.adminAlert.update({ where: { key }, data: { notifiedAt: now } });
    await tellAdmins(kind, { node, ...vars });
  }

  async function clear(kind: Kind, node: string) {
    const key = `${kind}:${node}`;
    if (known.has(key)) await db.adminAlert.deleteMany({ where: { key } });
  }
}

const minutesSince = (since: Date, now: Date) => Math.round((now.getTime() - since.getTime()) / MINUTE);
const gb = (mb: number) => Math.round(mb / 1024);

/**
 * Money came in for a server that no longer exists (its owner deleted it while
 * paying): nothing can be given for it, so an admin has to settle it. Never throws.
 */
export async function tellLostPayment(paymentId: string): Promise<void> {
  try {
    const p = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { user: { select: { email: true } } } });
    console.error("paid for a deleted server", p.id, p.amount, p.currency);
    await tellAdmins("payment", { amount: `${(p.amount / 100).toFixed(2)} ${p.currency}`, email: p.user.email, id: p.id }, "/admin/payments");
  } catch (err) {
    console.error("lost payment not told", paymentId, err);
  }
}

async function tellAdmins(kind: Kind, vars: Record<string, string | number>, path = "/admin") {
  const admins = await db.user.findMany({ where: { admin: true }, select: { id: true, email: true, locale: true } });
  for (const to of admins) {
    const t: Messages["admin"]["alerts"] = messages[isLocale(to.locale) ? to.locale : defaultLocale].admin.alerts;
    const title = format(t[kind].title, vars);
    const body = format(t[kind].text, vars);
    const url = `${siteUrl()}${path}`;
    await sendPush([to.id], { title, body, url });
    const mail = buttonMail({ kind: "alert", to: to.email, subject: title, paragraphs: [body], button: t.button, url, footer: format(kind === "payment" ? t.footerOnce : t.footer, { brand: BRAND_NAME }) });
    await sendMail(mail).catch((err) => console.error(`[mail] admin alert "${title}" failed:`, err));
  }
}
