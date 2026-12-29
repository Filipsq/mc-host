import { getApiSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { backupOffer, jobView } from "@/lib/serverJob";

// The long change running on the server (JobProvider.tsx asks every other second
// while its window is open), or with ?ask the question before one: is there a
// backup to choose, and about how long it takes. A route, since server actions
// run one at a time.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getApiSession();
  if (!session?.user?.id) return new Response("Unauthorized", { status: 401 });

  const { id } = await params;
  const server = await getServerFor(id, session.user.id, "view");
  if (!server) return new Response("Not found", { status: 404 });

  const body = new URL(req.url).searchParams.has("ask") ? await backupOffer(server) : { job: await jobView(id) };
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
