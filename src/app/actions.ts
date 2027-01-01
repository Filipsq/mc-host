"use server";

import { after } from "next/server";

import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AuthError } from "next-auth";
import { db } from "@/lib/db";
import { credentialsSchema } from "@/lib/credentials";
import { auth, signIn, signOut } from "@/auth";
import { CURRENCY_COOKIE, LOCALE_COOKIE, isCurrency, isLocale } from "@/i18n/config";
import { format, type Messages } from "@/i18n/messages";
import { getMessages, getPreferences } from "@/i18n/server";
import { BRAND_NAME } from "@/lib/brand";
import { buttonMail, sendMail } from "@/lib/mail";
import { RESET_LINK_MINUTES, changePassword, createResetToken, resetPassword } from "@/lib/passwordReset";
import { getSession } from "@/lib/session";
import { sendVerifyMail } from "@/lib/emailVerify";
import { REFERRAL_COOKIE, inviterFor } from "@/lib/referrals";
import { PUSH_COOKIE } from "@/lib/pushEndpoint";
import { deleteAccount } from "@/lib/accountDeletion";
import type { DeleteAccountState } from "@/components/DeleteAccountForm";
import { GIFT_COOKIE } from "@/lib/giftCookie";
import { START_PACK_COOKIE, startPackQuery } from "@/lib/startPack";
import { LOGIN_PER_EMAIL, RESETS_PER_IP, SIGNUPS_PER_IP, clientIp, hit, isLimited, loginLimited } from "@/lib/rateLimit";
import { isPanelPath } from "@/lib/panelPath";

export type AuthErrorCode = keyof Messages["auth"]["errors"];

// email is echoed back so the form keeps it after React resets inputs on submit.
export type FormState = { error?: AuthErrorCode; email?: string; sent?: boolean };

/** Where to land after signing in: the create page, asking the AI about a home page description, or the dashboard. */
async function afterSignIn(form: FormData) {
  const opis = String(form.get("opis") ?? "").trim().slice(0, 500);
  if (opis) return `/dashboard/new?opis=${encodeURIComponent(opis)}`;
  // Sent to the log-in page from a page of the panel (a link in an email): back to it.
  const next = String(form.get("next") ?? "");
  if (isPanelPath(next)) return next;
  const jar = await cookies();
  // Picked a mod pack or a plan on the home page before signing up: the create page with it.
  const pack = startPackQuery(jar.get(START_PACK_COOKIE)?.value);
  if (pack) {
    jar.delete(START_PACK_COOKIE);
    return `/dashboard/new?${pack}`;
  }
  // Opened a gift code before signing in: back to it.
  const gift = jar.get(GIFT_COOKIE)?.value;
  return gift ? `/prezent/odbierz?kod=${encodeURIComponent(gift)}` : "/dashboard";
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const parsed = credentialsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0];
    return {
      error: field === "email" ? "invalidEmail" : "passwordTooShort",
      email: String(form.get("email") ?? ""),
    };
  }

  const { email, password } = parsed.data;
  if (form.get("terms") !== "on") return { error: "termsRequired", email };
  if (await db.user.findUnique({ where: { email } })) {
    return { error: "emailTaken", email };
  }
  const signupKey = `signup:ip:${clientIp(await headers())}`;
  if (isLimited(signupKey, SIGNUPS_PER_IP.max, SIGNUPS_PER_IP.windowMs)) return { error: "tooManyAttempts", email };
  hit(signupKey);
  const { locale } = await getPreferences();
  // Signed up through a friend's invite link (see src/lib/referrals.ts).
  const jar = await cookies();
  const inviter = await inviterFor(jar.get(REFERRAL_COOKIE)?.value);
  const user = await db.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      termsAcceptedAt: new Date(),
      locale,
      referredById: inviter?.id,
    },
  });
  if (inviter) jar.delete(REFERRAL_COOKIE);
  // Warnings about the plan and the world go to this address, so a typo shows at once: no
  // link arrives. Friends' servers shared with it earlier join the account when it's confirmed.
  after(() => sendVerifyMail(user).catch((err) => console.error("[mail] email confirmation failed", user.id, err)));

  await signIn("credentials", { email, password, redirectTo: await afterSignIn(form) });
  return {};
}

/** "Sign in with Google" on both log-in and sign-up: the account is found, linked or made on the way back. */
export async function googleSignIn(form: FormData) {
  await signIn("google", { redirectTo: await afterSignIn(form) });
}

export async function logIn(_: FormState, form: FormData): Promise<FormState> {
  const email = credentialsSchema.shape.email.safeParse(String(form.get("email") ?? "").trim());
  if (email.success && loginLimited(email.data, clientIp(await headers()))) {
    return { error: "tooManyAttempts", email: String(form.get("email") ?? "") };
  }
  try {
    await signIn("credentials", {
      email: form.get("email"),
      password: form.get("password"),
      redirectTo: await afterSignIn(form),
    });
  } catch (err) {
    // signIn throws a redirect on success; only swallow real auth failures.
    if (err instanceof AuthError) {
      return { error: "wrongCredentials", email: String(form.get("email") ?? "") };
    }
    throw err;
  }
  return {};
}

// Always answers "sent", whether or not the account exists, so the form can't
// be used to find out who has one. The email goes out in the background for
// the same reason: waiting for it would make known addresses answer slower.
export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const raw = String(form.get("email") ?? "");
  const parsed = credentialsSchema.shape.email.safeParse(raw.trim());
  if (!parsed.success) return { error: "invalidEmail", email: raw };
  const email = parsed.data;
  const resetKey = `reset:ip:${clientIp(await headers())}`;
  if (isLimited(resetKey, RESETS_PER_IP.max, RESETS_PER_IP.windowMs)) return { error: "tooManyAttempts", email: raw };
  hit(resetKey);

  const token = await createResetToken(email);
  if (token) {
    const t = (await getMessages()).auth.resetMail;
    const url = `${process.env.APP_URL ?? "http://localhost:3000"}/nowe-haslo?token=${token}`;
    const vars = { brand: BRAND_NAME, email, minutes: RESET_LINK_MINUTES };
    const mail = buttonMail({
      kind: "reset",
      to: email,
      subject: format(t.subject, vars),
      paragraphs: [format(t.intro, vars), format(t.action, vars)],
      button: t.button,
      url,
      footer: t.ignore,
    });
    sendMail(mail).catch((err) => console.error(`[mail] password reset email to ${email} failed:`, err));
  }
  return { sent: true, email };
}

export async function setNewPassword(_: FormState, form: FormData): Promise<FormState> {
  const password = String(form.get("password") ?? "");
  if (!credentialsSchema.shape.password.safeParse(password).success) return { error: "passwordTooShort" };
  if (password !== form.get("confirm")) return { error: "passwordsDiffer" };

  const email = await resetPassword(String(form.get("token") ?? ""), password);
  if (!email) return { error: "linkInvalid" };
  await signIn("credentials", { email, password, redirectTo: "/dashboard?haslo=zmienione" });
  return {};
}

/** "Change password" in the dashboard: the current password, then the new one twice. */
export async function changePasswordAction(_: FormState, form: FormData): Promise<FormState> {
  const session = await getSession();
  const userId = session?.user?.id;
  const email = session?.user?.email;
  if (!userId || !email) redirect("/login");
  const password = String(form.get("password") ?? "");
  if (!credentialsSchema.shape.password.safeParse(password).success) return { error: "passwordTooShort" };
  if (password !== form.get("confirm")) return { error: "passwordsDiffer" };
  // Same limit as wrong passwords at sign-in, so a left-open session can't be used to guess it.
  const key = `pwchange:${userId}`;
  if (isLimited(key, LOGIN_PER_EMAIL.max, LOGIN_PER_EMAIL.windowMs)) return { error: "tooManyAttempts" };
  if ((await changePassword(userId, String(form.get("current") ?? ""), password)) !== "ok") {
    hit(key);
    return { error: "wrongPassword" };
  }
  // Signs this device in again, so only the other devices are logged out.
  await signIn("credentials", { email, password, redirectTo: "/dashboard?haslo=zmienione" });
  return {};
}

/** The customer deletes their own account (src/lib/accountDeletion.ts): email typed again, and the password if it has one. */
export async function deleteOwnAccountAction(_: DeleteAccountState, form: FormData): Promise<DeleteAccountState> {
  const session = await getSession();
  const userId = session?.user?.id;
  if (!userId) redirect("/login");
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true, passwordHash: true } });
  if (!user) redirect("/login");
  if (String(form.get("email") ?? "").trim().toLowerCase() !== user.email.toLowerCase()) return { error: "email" };
  // Same limit as changing the password, so a session left open can't be used to guess it.
  const key = `pwchange:${userId}`;
  if (isLimited(key, LOGIN_PER_EMAIL.max, LOGIN_PER_EMAIL.windowMs)) return { error: "tooManyAttempts" };
  if (user.passwordHash && !(await bcrypt.compare(String(form.get("password") ?? ""), user.passwordHash))) {
    hit(key);
    return { error: "wrongPassword" };
  }
  let result;
  try {
    result = await deleteAccount(userId);
  } catch (err) {
    console.error("account deletion failed", userId, err);
    return { error: "failed" };
  }
  if (result === "serverFailed" || result === "admin" || result === "missing") return { error: result };
  console.info("user deleted own account", userId, result);
  await signOut({ redirectTo: "/" });
  return { done: true };
}

export async function logOut() {
  // This device stops getting the account's notifications; signing in again turns them back on.
  const [session, jar] = await Promise.all([auth(), cookies()]);
  const endpoint = jar.get(PUSH_COOKIE)?.value;
  if (endpoint && session?.user?.id) {
    await db.pushSubscription.deleteMany({ where: { endpoint, userId: session.user.id } });
  }
  await signOut({ redirectTo: "/" });
}

const YEAR = 60 * 60 * 24 * 365;

export async function setPreferences(form: FormData) {
  const jar = await cookies();
  const locale = form.get("locale");
  const currency = form.get("currency");
  if (isLocale(locale)) {
    jar.set(LOCALE_COOKIE, locale, { maxAge: YEAR, sameSite: "lax", path: "/" });
    // Emails follow the language the user reads the site in.
    const userId = (await auth())?.user?.id;
    if (userId) await db.user.updateMany({ where: { id: userId }, data: { locale } });
  }
  if (isCurrency(currency)) jar.set(CURRENCY_COOKIE, currency, { maxAge: YEAR, sameSite: "lax", path: "/" });
  revalidatePath("/", "layout");
}
