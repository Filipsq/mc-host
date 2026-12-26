import { after } from "next/server";
import { answer, discordOn, fromDiscord, isPrivate, type Interaction } from "@/lib/discord";

// Discord sends every bot command and button click here (the application's
// "Interactions Endpoint URL"). It waits only 3 seconds, so it gets "thinking"
// at once and the answer follows as an edit of that message.
export async function POST(req: Request) {
  if (!discordOn()) return new Response("Not found", { status: 404 });
  const body = await req.text();
  if (!fromDiscord(req.headers, body)) return new Response("Bad signature", { status: 401 });
  const interaction = JSON.parse(body) as Interaction;
  if (interaction.type === 1) return Response.json({ type: 1 });
  if (interaction.type !== 2 && interaction.type !== 3) return new Response("Unknown interaction", { status: 400 });
  after(() => answer(interaction).catch((err) => console.error("discord answer failed", err)));
  // 5: a new message to fill in (64: only its author sees it); 6: the button's message will change.
  return Response.json(interaction.type === 3 ? { type: 6 } : { type: 5, data: isPrivate(interaction) ? { flags: 64 } : {} });
}
