"use client";

import { useActionState } from "react";
import Link from "next/link";
import CopyButton from "@/components/CopyButton";
import { turnOffTwoFactor, verifyTwoFactor } from "./actions";
import type { Messages } from "@/i18n/messages";

type Props = {
  t: Messages["twoFactor"];
  mode: "setup" | "verify" | "off" | "done";
  backup: boolean; // a backup code works too, so the field takes letters
  copy: { label: string; done: string };
};

export default function TwoFactorForm({ t, mode, backup, copy }: Props) {
  const [state, formAction, pending] = useActionState(mode === "off" ? turnOffTwoFactor : verifyTwoFactor, {});
  if (state.backupCodes) {
    return (
      <section className="card stack">
        <p className="notice success" role="status">{t.turnedOn}</p>
        <h2>{t.backupTitle}</h2>
        <p>{t.backupText}</p>
        <ul className="backup-codes">
          {state.backupCodes.map((c) => (
            <li key={c}><code>{c}</code></li>
          ))}
        </ul>
        <div className="row-inline wrap">
          <CopyButton text={state.backupCodes.join("\n")} label={copy.label} copiedLabel={copy.done} />
          <Link className="button" href="/dashboard">{t.saved}</Link>
        </div>
      </section>
    );
  }
  if (mode === "done") {
    return (
      <section className="card stack">
        <p>{t.isOn}</p>
        <Link className="button secondary" href="/dashboard/haslo">{t.settings}</Link>
      </section>
    );
  }
  return (
    <form action={formAction} className="card stack">
      <label>
        {backup ? t.codeOrBackup : t.codeLabel}
        <input
          name="code"
          inputMode={backup ? "text" : "numeric"}
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          pattern={backup ? undefined : "[0-9 ]{6,7}"}
          maxLength={backup ? 20 : 7}
          required
          autoFocus={mode !== "off"}
        />
      </label>
      {state.error && <p className="error" role="alert">{t.errors[state.error]}</p>}
      <button type="submit" disabled={pending} className={mode === "off" ? "secondary" : undefined}>
        {pending ? t.wait : mode === "setup" ? t.confirm : mode === "off" ? t.turnOff : t.verify}
      </button>
    </form>
  );
}
