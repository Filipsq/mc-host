import { sameSecret } from "@/lib/sameSecret";
import { runBillingJob } from "@/lib/billing";
import { registerDiscordCommands } from "@/lib/discord";

// Call every few minutes from a scheduler (cron, systemd timer, Vercel Cron)
// with "Authorization: Bearer $CRON_SECRET".
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !sameSecret(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return new Response("Unauthorized", { status: 401 });
  }
  await registerDiscordCommands().catch((err) => console.error(err));
  return Response.json(await runBillingJob());
}
