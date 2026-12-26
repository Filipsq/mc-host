import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import QRCode from "qrcode";
import { getHalfSession } from "@/lib/session";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/admin";
import { passedTwoFactor } from "@/lib/adminTwoFactor";
import { newSecret, otpauthUrl } from "@/lib/totp";
import { BRAND_NAME } from "@/lib/brand";
import { getMessages } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { logOut } from "../actions";
import LinkedText from "@/components/legal/LinkedText";
import TwoFactorForm from "./TwoFactorForm";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getMessages()).twoFactor.title, robots: { index: false } };
}

/** The second step: setting up the authenticator app the first time, then a code once per sign-in. A must for admins, a choice for customers. */
export default async function TwoFactorPage() {
  const session = await getHalfSession();
  if (!session?.user?.id) redirect("/login");
  const userId = session.user.id;
  let user = await db.user.findUnique({ where: { id: userId }, select: { admin: true, email: true, totpSecret: true, totpEnabledAt: true } });
  if (!user) notFound();
  const { admin } = user;
  if (admin && (await isAdmin(userId))) redirect("/admin");
  // No redirect here: turning it on renders this page again, and the form still has to show the backup codes.
  const done = !admin && !!user.totpEnabledAt && (await passedTwoFactor(userId, "customer"));
  // The first visit makes the secret; it stays the same until a right code turns it on.
  if (!user.totpSecret) {
    await db.user.updateMany({ where: { id: userId, totpSecret: null }, data: { totpSecret: newSecret() } });
    user = await db.user.findUnique({ where: { id: userId }, select: { admin: true, email: true, totpSecret: true, totpEnabledAt: true } });
    if (!user?.totpSecret) notFound();
  }
  const all = await getMessages();
  const t = all.twoFactor;
  const setup = !user.totpEnabledAt;
  // Made on our server from the account's own secret, not from anyone's input.
  const qr = setup
    ? await QRCode.toString(otpauthUrl(user.totpSecret!, user.email, BRAND_NAME), {
        type: "svg",
        margin: 1,
        color: { dark: "#0b0f14", light: "#ffffff" },
      })
    : null;
  return (
    <main className="wide-form stack">
      <h1>{t.title}</h1>
      {!done && <p className="muted">{setup ? (admin ? t.setupIntro : t.setupIntroCustomer) : admin ? t.verifyIntro : t.verifyIntroCustomer}</p>}
      {qr && (
        <div className="card stack">
          <span style={{ display: "block", maxWidth: 220 }} dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="phone-only">
            <a className="button secondary" href={otpauthUrl(user.totpSecret!, user.email, BRAND_NAME)}>{t.openApp}</a>
          </p>
          <p className="muted small">{t.manual}</p>
          <code style={{ wordBreak: "break-all" }}>{user.totpSecret!.replace(/(.{4})/g, "$1 ").trim()}</code>
        </div>
      )}
      <TwoFactorForm t={t} mode={done ? "done" : setup ? "setup" : "verify"} backup={!admin && !setup} copy={{ label: all.server.copy, done: all.server.copied }} />
      {done ? null : admin ? (
        <p className="muted small">{format(t.lost, { email: user.email })}</p>
      ) : setup ? (
        <Link href="/dashboard/haslo">{t.notNow}</Link>
      ) : (
        <>
          <p className="muted small">
            <LinkedText text={t.lostCustomer} href="/kontakt" label={t.lostContact} />
          </p>
          <form action={logOut}>
            <button type="submit" className="secondary small">{all.dashboard.logOut}</button>
          </form>
        </>
      )}
    </main>
  );
}
