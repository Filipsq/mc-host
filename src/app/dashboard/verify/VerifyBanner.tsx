"use client";

import { useActionState } from "react";
import { sendVerifyLinkAction } from "./actions";
import type { Messages } from "@/i18n/messages";
import { format } from "@/i18n/messages";

/** On the server list until the address is confirmed; friends' invitations (`count`) wait for that too. */
export default function VerifyBanner({ t, email, count, google }: { t: Messages["emailVerify"]; email: string; count: number; google: boolean }) {
  const [state, action, pending] = useActionState(sendVerifyLinkAction, {});
  return (
    <div className="card stack">
      <strong>{t.bannerTitle}</strong>
      <p className="muted small">{format(count > 0 ? t.banner : t.bannerPlain, { n: count, email })}</p>
      {state.sent ? (
        <p className="notice success">{format(t.sent, { email })}</p>
      ) : (
        <form action={action}>
          {state.error && <p className="error">{t.tooMany}</p>}
          <button type="submit" className="button small" disabled={pending}>
            {pending ? t.sending : t.send}
          </button>
        </form>
      )}
      {google && (state.sent || state.error) && <p className="muted small">{format(t.noMail, { email })}</p>}
    </div>
  );
}
