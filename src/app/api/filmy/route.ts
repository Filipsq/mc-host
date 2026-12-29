import { mayUpload, PromoFileError, savePromoFile } from "@/lib/promoFiles";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

// Puts one of our own films or thumbnails under a public link for Metricool:
// PUT /api/filmy?publish=<ISO date> with "Authorization: Bearer <PROMO_FILES_KEY>" and the file as the body.
// Answers {"url", "size", "expires"}.
export async function PUT(req: Request) {
  if (!mayUpload(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (!req.body) return Response.json({ error: "badType" }, { status: 400 });
  const length = Number(req.headers.get("content-length") ?? NaN);
  try {
    const publish = new URL(req.url).searchParams.get("publish");
    const saved = await savePromoFile(req.body, publish, Number.isFinite(length) ? length : undefined);
    return Response.json({ url: `${siteUrl()}/filmy/${saved.name}`, size: saved.size, expires: saved.expires.toISOString() });
  } catch (err) {
    if (err instanceof PromoFileError) {
      const status = err.code === "tooBig" ? 413 : err.code === "noSpace" ? 507 : 400;
      return Response.json({ error: err.code }, { status });
    }
    console.error("promo file not saved", err);
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
