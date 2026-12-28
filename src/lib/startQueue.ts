import "server-only";
import type { Prisma } from "@prisma/client";
import { logServerEvent } from "./serverEvents";
import { db } from "./db";
import * as agent from "./agent";
import { beingMoved, buildAndStart, startElsewhere } from "./servers";
import { sendPush } from "./push";
import { messages, format } from "@/i18n/messages";
import { defaultLocale, isLocale } from "@/i18n/config";

// A free server that finds no room when started waits in line (Server.queuedAt)
// instead of being turned away: the panel tries again while its owner looks, and
// this job every few minutes, oldest first, telling the owner once it runs.

/** After this long nobody is waiting any more: the server leaves the line. */
export const QUEUE_HOURS = 3;

// A free server that fell asleep keeps status RUNNING in the database (only its
// owner's Stop makes it STOPPED), so both can wait in line. This job used to drop
// every RUNNING one from the line; the panel then put it back at the end, and its
// owner saw their place go from 1st to 2nd or 4th, again and again (KUPASMP on n6,
// 2026-12-21), while it never started.
const WAITING_STATUSES = ["STOPPED", "RUNNING", "SLEEPING"] as const;

/** Starts the waiting free servers that now have room. Returns how many started. */
export async function startQueued(now = new Date()): Promise<number> {
  await db.server.updateMany({
    where: {
      queuedAt: { lt: new Date(now.getTime() - QUEUE_HOURS * 60 * 60 * 1000) },
    },
    data: { queuedAt: null },
  });
  const waiting = await db.server.findMany({
    where: { queuedAt: { not: null } },
    orderBy: { queuedAt: "asc" },
    include: { owner: { select: { locale: true } } },
  });
  // A machine that turned one away has no room for those behind it either.
  const full = new Set<string>();
  let started = 0;
  for (const listed of waiting) {
    // Read again: with a move or two before it, this line can be many minutes old.
    const s = await db.server.findUnique({ where: { id: listed.id }, include: { owner: { select: { locale: true } } } });
    if (!s?.queuedAt || beingMoved(s)) continue;
    if (s.plan !== "FREE" || !(WAITING_STATUSES as readonly string[]).includes(s.status)) {
      await db.server.updateMany({
        where: { id: s.id },
        data: { queuedAt: null },
      });
      continue;
    }
    if (full.has(s.node)) continue;
    // Already up (started some other way, e.g. a player woke it): it leaves the line.
    const live = await agent.getServerState(s.id).catch(() => null);
    if (live && (live.state === "running" || live.state === "restarting")) {
      await db.server.updateMany({ where: { id: s.id }, data: { queuedAt: null } });
      continue;
    }
    let node = s.node;
    try {
      if (s.pluginsPending || s.edition === "HYTALE")
        await buildAndStart(s);
      else
        await agent.startServer(s.id).catch(async (err) => {
          if (!(err instanceof agent.AgentError && err.status === 404))
            throw err;
          await buildAndStart(s);
        });
    } catch (err) {
      if (agent.isFull(err)) {
        // Another machine may really have room now: it moves there and starts.
        const moved = await startElsewhere(s).catch(() => null);
        if (!moved) {
          full.add(s.node);
          continue;
        }
        node = moved.node;
      } else {
        // Something else is wrong with it: its owner sees why on clicking Start.
        console.error("queued server not started", s.id, err);
        await db.server.updateMany({
          where: { id: s.id },
          data: { queuedAt: null },
        });
        continue;
      }
    }
    // Unless its owner started or left the line meanwhile.
    const claim = await db.server.updateMany({
      where: { id: s.id, queuedAt: { not: null } },
      data: { status: "RUNNING", pluginsPending: false, queuedAt: null },
    });
    if (claim.count === 0) continue;
    started++;
    await logServerEvent(s, "queueStart", node, { system: true });
    const t =
      messages[isLocale(s.owner.locale) ? s.owner.locale : defaultLocale].server
        .queue;
    await sendPush([s.ownerId], {
      title: t.pushTitle,
      body: format(t.pushBody, { server: s.name }),
      url: `/dashboard/servers/${s.id}`,
    });
  }
  return started;
}

/**
 * Where a waiting server stands: how many free servers wait for its machine, and
 * its own place (1 = next to start). Shown in the queue window on its panel. Each
 * machine's line moves on its own (startQueued), so others' don't count.
 */
export async function queuePlace(queuedAt: Date, node: string) {
  const where: Prisma.ServerWhereInput = { queuedAt: { not: null }, plan: "FREE", status: { in: [...WAITING_STATUSES] }, node };
  const [waiting, ahead] = await Promise.all([
    db.server.count({ where }),
    db.server.count({ where: { ...where, queuedAt: { lt: queuedAt } } }),
  ]);
  return { waiting: Math.max(waiting, ahead + 1), place: ahead + 1 };
}
