import { diagnostics } from "@/lib/diag";

export const dynamic = "force-dynamic";

// Read-only diagnostics for Claude (src/lib/diag.ts). Only GET: nothing here changes anything.
export async function GET(req: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const { status, body } = await diagnostics(req, (await params).path ?? []);
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
