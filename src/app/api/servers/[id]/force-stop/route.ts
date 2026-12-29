import type { ServerStatus } from "@prisma/client";
import { getApiSession } from "@/lib/session";
import { allows, getServerAccess } from "@/lib/access";
import { adminWorking } from "@/lib/adminWork";
import { jobBlocks } from "@/lib/serverJob";
import { db } from "@/lib/db";
import { forceStopServer } from "@/lib/agent";
import { logServerEvent } from "@/lib/serverEvents";

const UNPAID: ServerStatus[] = ["SUSPENDED", "AWAITING_PAYMENT"];

// "Wymuś zatrzymanie" next to a stop that takes too long (ServerControls.tsx):
// kills the container without saving. A route, not a server action, because
// the panel's server actions run one at a time and the slow stop is still running.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return Response.json({ error: "forbidden" }, { status: 403 });
  const session = await getApiSession();
  if (!session?.user?.id) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const access = await getServerAccess(id, session.user.id);
  if (!access || !allows(access, "view")) return Response.json({ error: "notFound" }, { status: 404 });
  if (access.role !== "admin" && adminWorking(access.server)) return Response.json({ error: "adminWorking" }, { status: 409 });
  if (jobBlocks(id)) return Response.json({ error: "changing" }, { status: 409 });
  const server = access.server;
  // Unpaid, so it's off already.
  if (UNPAID.includes(server.status)) return Response.json({ ok: true });
  try {
    await forceStopServer(server.id);
  } catch (err) {
    console.error("force stop failed", server.id, err);
    return Response.json({ error: "failed" }, { status: 502 });
  }
  // Not if it was suspended meanwhile: "stopped" could be started again without paying.
  await db.server.updateMany({ where: { id: server.id, status: { notIn: UNPAID } }, data: { status: "STOPPED", queuedAt: null } });
  await logServerEvent(server, "stop", "wymuszone");
  return Response.json({ ok: true });
}
