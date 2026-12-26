import type { Metadata } from "next";
import Link from "next/link";
import AuthForm from "../AuthForm";
import GoogleButton from "../GoogleButton";
import AuthShell from "../AuthShell";
import { googleEnabled } from "@/lib/googleAuth";
import { logIn } from "../actions";
import { panelPathFrom } from "@/lib/panelPath";
import { getMessages } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { Sparkles } from "lucide-react";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getMessages()).auth.logInTitle, robots: { index: false } };
}

type Props = { searchParams: Promise<{ opis?: string; error?: string; callbackUrl?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const [all, { opis: raw, error, callbackUrl }] = await Promise.all([getMessages(), searchParams]);
  const t = all.auth;
  const opis = raw?.trim().slice(0, 500) || undefined;
  const next = panelPathFrom(callbackUrl);
  return (
    <AuthShell
      title={t.logInTitle}
      subtitle={t.logInSubtitle}
      below={
        <p className="auth-switch muted">
          {t.newHere} <Link href={opis ? `/signup?opis=${encodeURIComponent(opis)}` : "/signup"}>{t.createAccount}</Link>
        </p>
      }
    >
      {opis && (
        <p className="notice ai-note">
          <Sparkles size={16} aria-hidden /> {format(all.ai.signupNote, { text: opis })}
        </p>
      )}
      {/* Sent back here by a Google sign-in that didn't work. */}
      {error && <p className="error">{t.googleFailed}</p>}
      <AuthForm action={logIn} submitLabel={t.logInSubmit} t={t} forgot opis={opis} next={next} />
      {googleEnabled && (
        <>
          <p className="auth-or muted small">{t.or}</p>
          <GoogleButton t={t} legal={all.legal} opis={opis} next={next} />
        </>
      )}
    </AuthShell>
  );
}
