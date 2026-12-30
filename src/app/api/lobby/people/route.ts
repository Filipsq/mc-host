import { NextResponse, type NextRequest } from "next/server";
import { getApiSession } from "@/lib/session";
import { lobbyPeople } from "@/lib/lobby";

export const dynamic = "force-dynamic";

/** Nicknames starting with `?q=`, offered while someone types "@" in the players' chat. */
export async function GET(req: NextRequest) {
  const session = await getApiSession();
  if (!session?.user?.id) return NextResponse.json({ error: "signedOut" }, { status: 401 });
  const names = await lobbyPeople(session.user.id, req.nextUrl.searchParams.get("q") ?? "");
  return NextResponse.json({ names }, { headers: { "cache-control": "no-store" } });
}
