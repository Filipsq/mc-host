import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { base32Encode } from "./totp";

// The second step after the password: a code from an authenticator app. An
// admin's powers (the admin panel, every server's panel, the chats) need it
// every few hours; a customer who turned it on needs it once per sign-in
// (src/lib/session.ts). Passing it leaves a signed cookie tied to that sign-in.

const KINDS = {
  admin: { cookie: "mch_admin2fa", tag: "admin2fa", hours: 12 },
  customer: { cookie: "mch_2fa", tag: "customer2fa", hours: 90 * 24 },
};
type Kind = keyof typeof KINDS;

const sign = (kind: Kind, userId: string, signedInAt: number, expires: number) =>
  createHmac("sha256", process.env.AUTH_SECRET ?? "")
    .update(`${KINDS[kind].tag}:${userId}:${signedInAt}:${expires}`)
    .digest("base64url");

/** Whether this request's user entered a code since signing in (an admin: also within the last few hours). */
export async function passedTwoFactor(userId: string, kind: Kind = "admin"): Promise<boolean> {
  if (!process.env.AUTH_SECRET) return false;
  try {
    const [session, jar] = await Promise.all([auth(), cookies()]);
    if (session?.user?.id !== userId) return false;
    const [expires, given] = (jar.get(KINDS[kind].cookie)?.value ?? "").split(".");
    if (!(Number(expires) > Date.now()) || !given) return false;
    const expected = Buffer.from(sign(kind, userId, session.signedInAt ?? 0, Number(expires)));
    const got = Buffer.from(given);
    return got.length === expected.length && timingSafeEqual(got, expected);
  } catch {
    // Outside a request (no cookies): never passed.
    return false;
  }
}

/** Remembers, for this sign-in, that the user entered a right code. */
export async function rememberTwoFactor(userId: string, kind: Kind = "admin") {
  const session = await auth();
  const { cookie, hours } = KINDS[kind];
  const expires = Date.now() + hours * 60 * 60 * 1000;
  (await cookies()).set(cookie, `${expires}.${sign(kind, userId, session?.signedInAt ?? 0, expires)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: hours * 60 * 60,
  });
}

/** One-time codes for a lost phone, shown once, e.g. "K7QD-3MXA-P2WE" (60 bits). */
export const newBackupCodes = () =>
  Array.from({ length: 8 }, () => base32Encode(randomBytes(8)).slice(0, 12).replace(/(.{4})(?=.)/g, "$1-"));

/** What's kept of a backup code; typed with or without dashes, in any case. */
export const backupCodeHash = (code: string) =>
  createHash("sha256").update(code.toUpperCase().replace(/[^A-Z2-7]/g, "")).digest("hex");
