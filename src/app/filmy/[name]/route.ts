import { deletePromoFile, findPromoFile, mayUpload, parseRange, streamPromoFile } from "@/lib/promoFiles";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ name: string }> };

// A film or thumbnail waiting to be published (src/lib/promoFiles.ts), readable by anyone with the link.
export async function GET(req: Request, { params }: Context) {
  const { name } = await params;
  const file = await findPromoFile(name);
  if (!file) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Content-Type": file.type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex",
  });
  const range = parseRange(req.headers.get("range"), file.size);
  if (range === "bad") {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${file.size}` } });
  }
  const { start, end } = range ?? { start: 0, end: file.size - 1 };
  headers.set("Content-Length", String(end - start + 1));
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${file.size}`);
  const body = req.method === "HEAD" ? null : streamPromoFile(name, start, end, req.signal);
  return new Response(body, { status: range ? 206 : 200, headers });
}

export async function DELETE(req: Request, { params }: Context) {
  if (!mayUpload(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { name } = await params;
  return (await deletePromoFile(name)) ? Response.json({ ok: true }) : Response.json({ error: "notFound" }, { status: 404 });
}
