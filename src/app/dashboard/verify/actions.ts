"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { sendVerifyMail } from "@/lib/emailVerify";
import { hit, isLimited, unhit } from "@/lib/rateLimit";

export type VerifyState = { sent?: boolean; error?: "tooMany" | "failed" };

const LINKS = { max: 3, windowMs: 60 * 60_000 };

/** Emails the signed-in user a link that confirms their address. */
export async function sendVerifyLinkAction(): Promise<VerifyState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login?callbackUrl=/dashboard");
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { id: true, email: true, locale: true, emailVerifiedAt: true } });
  if (!user) return {};
  if (user.emailVerifiedAt) {
    // Confirmed in the meantime, e.g. in the browser of a mail app: the banner goes away.
    revalidatePath("/dashboard");
    return {};
  }
  const key = `verify-email:${user.id}`;
  if (isLimited(key, LINKS.max, LINKS.windowMs)) return { error: "tooMany" };
  hit(key);
  try {
    await sendVerifyMail(user);
  } catch (err) {
    console.error("[mail] email confirmation failed", user.id, err);
    unhit(key); // no link went out, so this doesn't use up one of the tries
    return { error: "failed" };
  }
  return { sent: true };
}

/** Google proves the address at once, with no email: signing in with it confirms the account (src/lib/googleAuth.ts). */
export async function googleConfirmAction() {
  const session = await getSession();
  if (!session?.user?.email) redirect("/login?callbackUrl=/dashboard");
  // Google's window starts on this address, so nobody signs in to another one by mistake.
  await signIn("google", { redirectTo: "/dashboard" }, { login_hint: session.user.email });
}
