import { getApiSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { iconVersion, readServerIcon } from "@/lib/serverIcon";

// The server's own icon (server-icon.png) for the panel: GET ?v=<its version>.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getApiSession();
  if (!session?.user?.id) return new Response("Not found", { status: 404 });
  const { id } = await params;
  const server = await getServerFor(id, session.user.id, "view");
  const png = server?.edition === "JAVA" ? await readServerIcon(server.id) : null;
  if (!png) return new Response("Not found", { status: 404 });
  // Kept for good only under its own version: a changed picture gets another address.
  const same = new URL(req.url).searchParams.get("v") === iconVersion(png);
  return new Response(png, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": same ? "private, max-age=31536000, immutable" : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
