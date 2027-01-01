import "server-only";
import { getServerState, type ServerStats } from "./agent";
import { BRAND_NAME } from "./brand";
import { db } from "./db";
import { buttonMail, sendMail } from "./mail";
import { sendPush } from "./push";
import { logServerEvent } from "./serverEvents";
import { siteUrl } from "./site";
import { defaultLocale, isLocale } from "@/i18n/config";
import { format, messages } from "@/i18n/messages";

// A server that crashed and isn't being repaired stays off until someone starts
// it, so its owner is told: a notification on every plan, an email too on a paid
// one. Runs with the billing job, every five minutes. At most once in TELL_MS
// for a server, so one that crashes on every start doesn't flood them.

const TELL_MS = 12 * 60 * 60 * 1000;
/** Most servers told about in one run: when a whole machine had trouble, its admins know already. */
const MAX_AT_ONCE = 40;

export async function tellCrashes(now: Date, stats: ServerStats[]): Promise<number> {
  const crashed = stats.filter((s) => s.state !== "running" && s.stopReason === "crashed").map((s) => s.id);
  if (crashed.length === 0) return 0;
  const quiet = [{ crashToldAt: null }, { crashToldAt: { lt: new Date(now.getTime() - TELL_MS) } }];
  const servers = await db.server.findMany({
    where: { id: { in: crashed }, status: "RUNNING", deleteAt: null, adminTest: false, OR: quiet },
    include: { owner: { select: { email: true, locale: true } } },
    take: MAX_AT_ONCE,
  });
  let told = 0;
  for (const s of servers) {
    // Asked again: someone may have started it meanwhile. The start time keeps the history to one line per crash.
    const state = await getServerState(s.id).catch(() => null);
    if (!state?.startedAt || state.state === "running" || state.stopReason !== "crashed") continue;
    // An old crash nobody started the server after was told about when it happened.
    if (s.crashToldAt && Date.parse(state.startedAt) < s.crashToldAt.getTime()) continue;
    const claim = await db.server.updateMany({ where: { id: s.id, OR: quiet }, data: { crashToldAt: now } });
    if (claim.count === 0) continue;
    await logServerEvent(s, "crash", state.exitCode ? `kod ${state.exitCode}` : "", { system: true, ref: state.startedAt });
    const t = messages[isLocale(s.owner.locale) ? s.owner.locale : defaultLocale].crashMail;
    const vars = { server: s.name, brand: BRAND_NAME };
    const url = `${siteUrl()}/dashboard/servers/${s.id}`;
    await sendPush([s.ownerId], { title: format(t.subject, vars), body: format(t.push, vars), url });
    if (s.plan !== "FREE") {
      await sendMail(
        buttonMail({
          kind: "alert",
          to: s.owner.email,
          subject: format(t.subject, vars),
          paragraphs: t.paragraphs.map((p) => format(p, vars)),
          button: t.button,
          url,
          footer: format(t.footer, vars),
        }),
      ).catch((err) => console.error("[mail] crash notice failed", s.id, err));
    }
    told++;
  }
  return told;
}
