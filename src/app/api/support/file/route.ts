import { NextResponse, type NextRequest } from "next/server";
import { getApiSession } from "@/lib/session";
import { isAdmin } from "@/lib/admin";
import { getPreferences } from "@/i18n/server";
import { FILE_MAX_BYTES, fileLimit, postMessage, seenTime, type SendError } from "@/lib/support";

export const dynamic = "force-dynamic";

/** Room for the form's other fields and boundaries around the file. */
const FORM_EXTRA = 64 * 1024;

/**
 * Who is sending a file right now. One at a time each: a file sits in memory
 * while it's saved, and files sent together would all pass the limits.
 */
const sending = new Set<string>();

const refuse = (error: SendError | "signedOut", status: number) => NextResponse.json({ ok: false, error }, { status });

/**
 * Sends a chat message with a file of any type, as multipart form data:
 * `file`, an optional `text`, `seen` (the newest message the open chat had), `replyTo`
 * (the message it answers), and `chat` (a user's id) when an admin answers that user. Pictures to show in the chat go to ../image.
 */
export async function POST(req: NextRequest) {
  // Only the site's own pages may post here.
  const origin = req.headers.get("origin");
  if (origin && URL.canParse(origin) && new URL(origin).host !== req.headers.get("host")) return refuse("signedOut", 403);
  const session = await getApiSession();
  if (!session?.user?.id) return refuse("signedOut", 401);
  const userId = session.user.id;
  // Browsers always say how much they send; without it the body could be endless.
  const length = Number(req.headers.get("content-length") ?? NaN);
  if (!(length <= FILE_MAX_BYTES + FORM_EXTRA)) return refuse("fileTooBig", 413);

  if (sending.has(userId)) return refuse("fileTooMany", 429);
  sending.add(userId);
  try {
    const admin = await isAdmin(userId);
    // Refused before the file is read, when it can be.
    const limit = admin ? null : await fileLimit(userId, Math.max(0, length - FORM_EXTRA));
    if (limit) return refuse(limit, 429);

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!form || !(file instanceof File)) return refuse("empty", 400);
    if (file.size > FILE_MAX_BYTES) return refuse("fileTooBig", 413);
    const sent = { name: file.name, data: new Uint8Array(await file.arrayBuffer()) };
    const text = String(form.get("text") ?? "");
    const chat = form.get("chat");
    const seen = seenTime(form.get("seen"));
    const replyToId = String(form.get("replyTo") ?? "") || undefined;
    const { locale } = await getPreferences();
    if (typeof chat === "string" && chat) {
      if (!admin) return refuse("signedOut", 403);
      return NextResponse.json(await postMessage(chat, "staff", userId, text, locale, { file: sent, seen, replyToId }));
    }
    return NextResponse.json(await postMessage(userId, "user", userId, text, locale, { file: sent, seen, replyToId }));
  } finally {
    sending.delete(userId);
  }
}
