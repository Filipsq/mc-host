import { NextResponse, type NextRequest } from "next/server";
import { getApiSession } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { getPreferences } from "@/i18n/server";
import { latestMessageAt, readChat, unreadCount } from "@/lib/support";
import { unseenPings } from "@/lib/lobby";
import { markAdminSeen } from "@/lib/presence";

export const dynamic = "force-dynamic";

/**
 * Polled by the open chat: `?since=` (the newest message it has) returns the
 * messages from then on, and marks the chat read if it had them all (readChat).
 * `&chat=<user id>` reads a user's chat as an admin.
 * Without `since` it only returns the counts for the help bubble's badges;
 * admins can add `latest` to also get when the newest message came in.
 */
export async function GET(req: NextRequest) {
  const session = await getApiSession();
  if (!session?.user?.id) return NextResponse.json({ error: "signedOut" }, { status: 401 });
  const userId = session.user.id;
  const params = req.nextUrl.searchParams;
  const admin = await isAdmin(userId);
  const headers = { "cache-control": "no-store" };
  if (admin) markAdminSeen();

  const since = params.get("since");
  if (since === null) {
    const [count, lobby, latest] = await Promise.all([
      unreadCount(userId, admin),
      // Tags and answers in the players' chat, which has its tab in the same bubble.
      admin ? 0 : unseenPings(userId),
      admin && params.has("latest") ? latestMessageAt() : undefined,
    ]);
    return NextResponse.json({ count, lobby, latest }, { headers });
  }

  const chat = params.get("chat");
  if (chat !== null && !admin) return NextResponse.json({ error: "notFound" }, { status: 404 });
  const from = new Date(since);
  const { locale } = await getPreferences();
  const state = await readChat(chat ?? userId, chat !== null ? "staff" : "user", locale, isNaN(from.getTime()) ? undefined : from);
  return NextResponse.json(state, { headers });
}
