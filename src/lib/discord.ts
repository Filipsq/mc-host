import "server-only";
import { createPublicKey, verify } from "node:crypto";
import { db } from "./db";
import { siteUrl } from "./site";
import { getLiveState, joinAddress, type LiveState } from "./servers";
import { canStartByLink, serverByStartToken } from "./startLink";
import { censor } from "./profanity";
import { startByLinkAction } from "@/app/dashboard/servers/actions";
import { format, messages, type Messages } from "@/i18n/messages";

// The Discord bot: "/serwer" shows whether the server is up, with a button
// that starts it. Discord calls /api/discord for every command and click, so
// nothing has to stay connected. "/polacz" ties a Discord server to one of ours
// with its start link (src/lib/startLink.ts), and the bot can do no more than
// that link can. Off until the DISCORD_ keys are set (deploy/README.md).

const API = process.env.DISCORD_API_URL || "https://discord.com/api/v10";
const appId = () => process.env.DISCORD_APP_ID ?? "";
export const discordOn = () => !!(appId() && process.env.DISCORD_PUBLIC_KEY);

/** Where the owner of a Discord server adds the bot to it. */
export const discordInviteUrl = () => `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(appId())}&scope=applications.commands`;

/** Whether Discord really sent this: it signs every call with the application's Ed25519 key. */
export function fromDiscord(headers: Headers, body: string) {
  const signature = headers.get("x-signature-ed25519") ?? "";
  const timestamp = headers.get("x-signature-timestamp") ?? "";
  const key = process.env.DISCORD_PUBLIC_KEY ?? "";
  if (!/^[0-9a-f]{128}$/i.test(signature) || !/^[0-9a-f]{64}$/i.test(key) || !timestamp) return false;
  // Node takes a bare Ed25519 key only wrapped as SPKI: this is the fixed beginning.
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(key, "hex")]);
  return verify(null, Buffer.from(timestamp + body), createPublicKey({ key: spki, format: "der", type: "spki" }), Buffer.from(signature, "hex"));
}

const MANAGE_GUILD = BigInt(32);

const COMMANDS = [
  { name: "serwer", description: "Pokaż, czy serwer działa, i uruchom go", description_localizations: { "en-US": "See if the server is up, and start it", "en-GB": "See if the server is up, and start it" } },
  {
    name: "polacz",
    description: "Połącz bota z serwerem na mchosting.pl",
    description_localizations: { "en-US": "Connect the bot to a server on mchosting.pl", "en-GB": "Connect the bot to a server on mchosting.pl" },
    default_member_permissions: String(MANAGE_GUILD),
    options: [{ type: 3, name: "link", description: "Link do uruchamiania z panelu: Dostęp znajomych", required: true, max_length: 200 }],
  },
  {
    name: "odlacz",
    description: "Odłącz bota od serwera",
    description_localizations: { "en-US": "Disconnect the bot from the server", "en-GB": "Disconnect the bot from the server" },
    default_member_permissions: String(MANAGE_GUILD),
  },
].map((c) => ({ ...c, type: 1, contexts: [0], integration_types: [0] }));

let registered = false;

/** Tells Discord the bot's commands, once after every start of the site. */
export async function registerDiscordCommands() {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (registered || !discordOn() || !token) return;
  const res = await fetch(`${API}/applications/${appId()}/commands`, {
    method: "PUT",
    headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(COMMANDS),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Discord commands: ${res.status} ${(await res.text()).slice(0, 200)}`);
  registered = true;
}

export type Interaction = {
  type: number; // 1 ping, 2 command, 3 button
  token: string;
  guild_id?: string;
  guild_locale?: string;
  member?: { permissions?: string };
  data?: { name?: string; custom_id?: string; options?: { name: string; value: unknown }[] };
};

type Message = { content: string; components: object[]; allowed_mentions: { parse: [] } };

const textsFor = (i: Interaction): Messages => messages[i.guild_locale && i.guild_locale !== "pl" ? "en" : "pl"];
const plain = (content: string): Message => ({ content, components: [], allowed_mentions: { parse: [] } });
/** A name as typed, so its characters don't turn into Discord formatting. */
const escape = (text: string) => text.replace(/[\\*_~`|>[\]()#]/g, "\\$&");

/** Whether only the person who asked should see the answer: "/polacz" is about the owner's secret link. */
export const isPrivate = (i: Interaction) => i.type === 2 && i.data?.name !== "serwer";

/** The answer to a command or a click; the server's message goes on changing while it starts. */
export async function answer(i: Interaction) {
  const all = textsFor(i);
  const t = all.discord;
  const guildId = i.guild_id;
  if (!guildId) return edit(i, plain(t.onlyServers));
  const name = i.type === 3 ? i.data?.custom_id : i.data?.name;

  if (name === "polacz" || name === "odlacz") {
    // Discord hides these commands from the rest, but its admins can change who sees what.
    if (!(BigInt(i.member?.permissions ?? "0") & (MANAGE_GUILD | BigInt(8)))) return edit(i, plain(t.notAllowed));
    if (name === "odlacz") {
      await db.discordLink.deleteMany({ where: { guildId } });
      return edit(i, plain(t.unlinked));
    }
    const token = String(i.data?.options?.find((o) => o.name === "link")?.value ?? "").trim().split(/[?#]/)[0].replace(/\/+$/, "").split("/").pop() ?? "";
    const server = await serverByStartToken(token);
    if (!server) return edit(i, plain(t.badLink));
    await db.discordLink.upsert({ where: { guildId }, create: { guildId, startToken: token }, update: { startToken: token } });
    return edit(i, plain(format(t.linked, { server: escape(censor(server.name)) })));
  }

  const link = await db.discordLink.findUnique({ where: { guildId } });
  if (!link) return edit(i, plain(t.notLinked));
  if (name !== "start") return edit(i, (await card(link.startToken, all)).message);

  const { error } = await startByLinkAction(link.startToken).catch(() => ({ error: "failed" as const }));
  let now = await card(link.startToken, all, error && all.startLink.errors[error]);
  await edit(i, now.message);
  if (error) return;
  // Discord lets the message be changed for 15 minutes after the click.
  for (let n = 0; n < 40 && now.live !== "online" && now.live !== null; n++) {
    await new Promise((r) => setTimeout(r, 10_000));
    const next = await card(link.startToken, all);
    if (next.message.content !== now.message.content) await edit(i, next.message);
    now = next;
  }
}

/** The server's message: its name, state and address, with the buttons that make sense now. */
async function card(token: string, all: Messages, note?: string): Promise<{ live: LiveState | null; message: Message }> {
  const t = all.discord;
  const server = await serverByStartToken(token);
  if (!server) return { live: null, message: plain(t.linkOff) };
  const live = await getLiveState(server);
  const { host, port } = joinAddress(server);
  const up = ["online", "starting", "restarting"].includes(live);
  const queued = !!server.queuedAt && !up;
  const lines = [
    `**${escape(censor(server.name))}** · ${all.server.live[live]}`,
    `\`${port ? `${host}:${port}` : host}\``,
    note ?? (live === "starting" ? t.starting : queued ? t.queued : null),
  ];
  const buttons = [
    ...(up || queued || !canStartByLink(server) || live === "unknown" ? [] : [{ type: 2, style: 3, label: all.startLink.start, custom_id: "start" }]),
    { type: 2, style: 2, label: t.refresh, custom_id: "refresh" },
    { type: 2, style: 5, label: t.howToJoin, url: `${siteUrl()}/start/${token}` },
  ];
  return { live, message: { content: lines.filter(Boolean).join("\n"), components: [{ type: 1, components: buttons }], allowed_mentions: { parse: [] } } };
}

/** Fills in the answer Discord already shows as "thinking". The token in the address is the permission. */
async function edit(i: Interaction, message: Message) {
  const res = await fetch(`${API}/webhooks/${appId()}/${encodeURIComponent(i.token)}/messages/@original`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Discord message: ${res.status} ${(await res.text()).slice(0, 200)}`);
}
