// The Help chat for the tests: people who write and look, a clock that moves only when
// told to, and stand-ins for the mail service and OpenBot, so nothing leaves the machine.
import { mock } from "node:test";
import { db } from "@/lib/db";
import { postMessage, readChat, type Side } from "@/lib/support";

export const SEC = 1000;
export const MIN = 60 * SEC;
export const HOUR = 60 * MIN;

type Mail = { to: string; subject: string; text: string };
/** Everything sent by email since the last `start`. */
export let mails: Mail[] = [];
/** What OpenBot's webhook got: its reply token is in there. */
export let asked: { token: string; message: string }[] = [];
/** Set to make the mail service refuse. */
export const mailService = { down: false, left: 300 };

process.env.APP_URL = "https://site.test";
process.env.AUTH_SECRET = "test";
process.env.BREVO_API_KEY = "test";
process.env.BREVO_API_URL = "https://mail.test";

globalThis.fetch = async (input, init) => {
  const url = String(input);
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.startsWith("https://mail.test")) {
    if (mailService.down) return new Response("down", { status: 500 });
    if (url.endsWith("/v3/account")) return Response.json({ plan: [{ type: "free", creditsType: "sendLimit", credits: mailService.left }, { type: "sms", credits: 0 }] });
    mails.push({ to: body.to[0].email, subject: body.subject, text: body.textContent });
    return new Response("{}", { status: 201 });
  }
  if (url === "https://openbot.test") {
    asked.push({ token: body.data.reply.token, message: body.data.customerMessage });
    return new Response(null, { status: 202 });
  }
  throw new Error(`the tests may not call ${url}`);
};

export let admin: { id: string; email: string };
let people = 0;
let days = 0;

/** An empty site at noon, a week after the last test, with one admin; `bot` switches the support bot on. */
export async function start({ bot = false } = {}) {
  if (!new URL(process.env.DATABASE_URL ?? "").pathname.endsWith("test")) throw new Error("not a test database");
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date(Date.UTC(2027, 0, 7 * ++days, 12)) });
  mails = [];
  asked = [];
  mailService.down = false;
  mailService.left = 300;
  process.env.OPENBOT_WEBHOOK_URL = bot ? "https://openbot.test" : "";
  process.env.OPENBOT_WEBHOOK_SECRET = bot ? "test" : "";
  await db.user.deleteMany();
  await db.mailCount.deleteMany();
  admin = await db.user.create({ data: { email: "admin@site.test", admin: true } });
}

/** Lets what a timer or a message started finish: it's a handful of queries, and this makes many more. */
export async function settled() {
  for (let i = 0; i < 40; i++) await db.user.count();
}

/** Moves the clock, and lets what it set off finish. */
export async function wait(ms: number) {
  // The chat's timers are shorter than 3 minutes: up to then in steps, because one may set another.
  const steps = Math.min(ms, 3 * MIN);
  for (let left = steps; left > 0; left -= 10 * SEC) {
    mock.timers.tick(Math.min(left, 10 * SEC));
    await settled();
  }
  if (ms > steps) mock.timers.tick(ms - steps);
  await settled();
}

/** A user with an account, their chat window and the admin's window of the same chat. */
export async function customer() {
  const user = await db.user.create({ data: { email: `gracz${++people}@site.test`, locale: "pl" } });
  /** One side's open chat window, working like SupportChat.tsx. */
  const open = (side: Side) => {
    let newest: string | undefined;
    const poll = async (since: string) => {
      const { messages } = await readChat(user.id, side, "pl", new Date(since));
      newest = messages.at(-1)?.at ?? newest;
      return messages.some((m) => m.fromStaff !== (side === "staff") && m.at > since);
    };
    return {
      /** The page arrives with the messages so far, but isn't open long enough to ask for more. */
      async load() {
        newest = (await readChat(user.id, side, "pl")).messages.at(-1)?.at;
      },
      /** The window is open and visible: they see everything there is. */
      async look() {
        mock.timers.tick(1); // not in the same millisecond as what happened before
        while (await poll(newest ?? new Date(0).toISOString()));
        await settled();
      },
      /** They send what they wrote with what's on their screen, which may be behind. */
      async send(text: string, more: Parameters<typeof postMessage>[5] = {}) {
        const sent = await postMessage(user.id, side, side === "staff" ? admin.id : user.id, text, "pl", { seen: newest ? new Date(newest) : undefined, ...more });
        if (!sent.ok) throw new Error(sent.error);
        await settled();
        mock.timers.tick(1); // no two messages in the same millisecond
        return { id: sent.message.id, at: new Date(sent.message.at) };
      },
    };
  };
  return {
    id: user.id,
    email: user.email,
    user: open("user"),
    staff: open("staff"),
    chat: () => db.supportChat.findUniqueOrThrow({ where: { userId: user.id } }),
    /** The emails this user got, and those the admin got about them. */
    mails: () => mails.filter((m) => m.to === user.email),
    adminMails: () => mails.filter((m) => m.to === admin.email && m.subject.includes(user.email)),
  };
}
