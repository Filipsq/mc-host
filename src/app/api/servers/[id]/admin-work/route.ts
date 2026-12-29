import { getApiSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { adminWorking } from "@/lib/adminWork";

// Whether an admin is working on the server right now, asked every few seconds
// by the owner's panel (AdminWorkDialog.tsx).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getApiSession();
  if (!session?.user?.id) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const server = await getServerFor(id, session.user.id, "view");
  if (!server) return new Response("Not found", { status: 404 });

  return Response.json({ working: adminWorking(server) }, { headers: { "Cache-Control": "no-store" } });
}
