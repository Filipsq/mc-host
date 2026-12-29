import { getApiSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { assistantProgress } from "@/app/dashboard/servers/[id]/asystent/run";

// How the AI assistant's work on the server goes; its chat asks every other
// second while it works. A route, since server actions run one at a time.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getApiSession();
  if (!session?.user?.id) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server) return new Response("Not found", { status: 404 });

  return Response.json(await assistantProgress(server.id), { headers: { "Cache-Control": "no-store" } });
}
