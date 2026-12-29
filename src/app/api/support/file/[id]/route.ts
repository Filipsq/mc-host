import { getApiSession } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { readChatFile } from "@/lib/support";

export const dynamic = "force-dynamic";

/**
 * A file from a chat, only for the chat's user and the admins. It's always a
 * download of unknown type, so a page or script someone sent can't open, let
 * alone run, on the site.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getApiSession();
  const { id } = await params;
  const file = session?.user?.id ? await readChatFile(id, session.user.id, await isAdmin(session.user.id)) : null;
  if (!file) return new Response("Not found", { status: 404 });
  const encoded = encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(Buffer.from(file.data), {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(file.size),
      "Content-Disposition": `attachment; filename="${file.name.replace(/[^\w.-]/g, "_")}"; filename*=UTF-8''${encoded}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
