import { claimMcoins, mcoinShopOn } from "@/lib/mcoins";
import { sameSecret } from "@/lib/sameSecret";

export const dynamic = "force-dynamic";

// The mchosting.pl network's core plugin (Filipsq/mc-server, McoinDelivery) asks here for mcoins
// bought on /mcoiny: POST {"nicks": [...]} with "Authorization: Bearer <MCOIN_SERVER_KEY>".
// The answer {"orders": [{"id", "nick", "mcoins"}]} is given out once; the plugin adds them.
export async function POST(req: Request) {
  const key = process.env.MCOIN_SERVER_KEY ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!mcoinShopOn() || !sameSecret(given, key)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { nicks?: unknown } | null;
  const nicks = Array.isArray(body?.nicks) ? body.nicks.filter((n): n is string => typeof n === "string" && n.length <= 17) : [];
  const orders = await claimMcoins(nicks);
  return Response.json({ orders });
}
