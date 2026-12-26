import { getApiSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { getLiveState } from "@/lib/servers";

/** The server's state now, for the panel that is open on it (LiveWatch.tsx). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getApiSession();
  if (!session?.user?.id) return new Response("Unauthorized", { status: 401 });
  const server = await getServerFor((await params).id, session.user.id, "view");
  if (!server) return new Response("Not found", { status: 404 });
  return Response.json({ live: await getLiveState(server) }, { headers: { "Cache-Control": "no-store" } });
}
