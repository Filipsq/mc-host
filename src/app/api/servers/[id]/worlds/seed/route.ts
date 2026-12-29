import { getApiSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { openFile } from "@/lib/agent";
import { unpackNbt } from "@/lib/nbt";
import { isKnownWorldName } from "@/lib/worlds";
import { seedFromLevelDat, seedMapUrl } from "@/lib/tools/seed";

// "Mapa ziarna" in Światy: reads the world's seed from level.dat and opens Chunkbase's map for it.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getApiSession();
  if (!session?.user?.id) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const url = new URL(req.url);
  const name = url.searchParams.get("name") ?? "";
  const server = await getServerFor(id, session.user.id, "view");
  if (!server || server.edition !== "JAVA" || !isKnownWorldName(name)) return new Response("Not found", { status: 404 });
  try {
    const res = await openFile(server.id, `${name}/level.dat`, { max: 1024 * 1024 });
    const seed = seedFromLevelDat((await unpackNbt(new Uint8Array(await res.arrayBuffer()))).root);
    if (!seed) throw new Error("no seed");
    return Response.redirect(seedMapUrl(seed), 302);
  } catch {
    return Response.redirect(new URL(`/dashboard/servers/${server.id}/worlds?seed=missing`, url), 303);
  }
}
