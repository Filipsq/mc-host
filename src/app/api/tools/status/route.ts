import { NextResponse } from "next/server";
import { clientIp, hit, isLimited } from "@/lib/rateLimit";
import { serverStatus } from "@/lib/tools/mcStatus";
import { parseAddress } from "@/lib/tools/serverAddress";

export const dynamic = "force-dynamic";

// The server status tool at /narzedzia/status-serwera. Anyone may use it, so it is limited
// per visitor and only ever contacts public addresses (see mcStatus.ts).

export async function GET(req: Request) {
  const url = new URL(req.url);
  const edition = url.searchParams.get("edycja") === "bedrock" ? "bedrock" : "java";
  const address = parseAddress(url.searchParams.get("adres") ?? "");
  if (!address) return NextResponse.json({ online: false, reason: "address" }, { status: 400 });
  const key = `status:${clientIp(req.headers)}`;
  if (isLimited(key, 20, 60_000)) return NextResponse.json({ online: false, reason: "limit" }, { status: 429 });
  hit(key);
  const result = await serverStatus(edition, address.host, address.port);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
