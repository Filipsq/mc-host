"use server";

import { redirect } from "next/navigation";
import { getHalfSession, getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { checkCode } from "@/lib/totp";
import { backupCodeHash, newBackupCodes, rememberTwoFactor } from "@/lib/adminTwoFactor";
import { hit, isLimited } from "@/lib/rateLimit";
import type { Messages } from "@/i18n/messages";

export type TwoFactorState = { error?: keyof Messages["twoFactor"]["errors"]; backupCodes?: string[] };

const TRIES = { max: 5, windowMs: 15 * 60_000 };

/** Whether the code is right, using it up: the app's current one, or (for customers) a backup code. */
async function spendCode(userId: string, typed: string): Promise<TwoFactorState> {
  const key = `2fa:${userId}`;
  if (isLimited(key, TRIES.max, TRIES.windowMs)) return { error: "tooMany" };
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { admin: true, totpSecret: true, totpLastStep: true, totpBackupCodes: true } });
  const step = user.totpSecret ? checkCode(user.totpSecret, typed, user.totpLastStep) : null;
  if (step !== null) {
    // Only one sign-in can use a code: the update counts only if no one used this step meanwhile.
    const used = await db.user.updateMany({
      where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
      data: { totpLastStep: step },
    });
    if (used.count > 0) return {};
  } else if (!user.admin) {
    const hash = backupCodeHash(typed);
    // Counts only while the code is still on the list, so it works once.
    const used = await db.user.updateMany({
      where: { id: userId, totpBackupCodes: { has: hash } },
      data: { totpBackupCodes: user.totpBackupCodes.filter((h) => h !== hash) },
    });
    if (used.count > 0) return {};
  }
  hit(key);
  return { error: "wrongCode" };
}

/** Checks the code: turns the second step on the first time, then lets this sign-in on. */
export async function verifyTwoFactor(_: TwoFactorState, form: FormData): Promise<TwoFactorState> {
  const session = await getHalfSession();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  const user = await db.user.findUnique({ where: { id: userId }, select: { admin: true, totpSecret: true, totpEnabledAt: true } });
  if (!user?.totpSecret) redirect("/dashboard");
  const { error } = await spendCode(userId, String(form.get("code") ?? ""));
  if (error) return { error };
  const setup = await db.user.updateMany({ where: { id: userId, totpEnabledAt: null }, data: { totpEnabledAt: new Date() } });
  await rememberTwoFactor(userId, user.admin ? "admin" : "customer");
  if (user.admin) redirect("/admin");
  if (setup.count === 0) redirect("/dashboard");
  const backupCodes = newBackupCodes();
  await db.user.update({ where: { id: userId }, data: { totpBackupCodes: backupCodes.map(backupCodeHash) } });
  return { backupCodes };
}

/** A customer turns the second step off again, with a code, so an unlocked browser isn't enough. */
export async function turnOffTwoFactor(_: TwoFactorState, form: FormData): Promise<TwoFactorState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  if (!session.needsCode) redirect("/dashboard/haslo");
  const { error } = await spendCode(session.user.id, String(form.get("code") ?? ""));
  if (error) return { error };
  await clearTwoFactor(session.user.id);
  redirect("/dashboard/haslo");
}

const clearTwoFactor = (userId: string) =>
  db.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpBackupCodes: [] } });
