"use client";

import { useActionState, useState } from "react";
import LinkedText from "@/components/legal/LinkedText";
import { format, type Messages } from "@/i18n/messages";
import { chipInAction } from "./actions";

type Props = {
  token: string;
  amounts: number[];
  min: number;
  max: number;
  monthly: number; // what 30 days cost
  from: number; // the time bought starts here
  locale: string;
  t: Messages["chipIn"];
  consent: string;
  legal: Messages["legal"];
};

export default function ChipInForm({ token, amounts, min, max, monthly, from, locale, t, consent, legal }: Props) {
  const [state, action, pending] = useActionState(chipInAction.bind(null, token), {});
  const [amount, setAmount] = useState(state.values?.amount ?? String(amounts[1]));
  const zloty = Number(amount);
  const fits = Number.isInteger(zloty) && zloty >= min && zloty <= max;
  const until = fits ? new Date(from + (zloty / monthly) * 30 * 24 * 60 * 60 * 1000).toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }) : "";
  return (
    <form action={action} className="card stack">
      <fieldset className="stack-tight chip-in-amounts">
        <legend>{t.amount}</legend>
        <div className="row-inline wrap">
          {amounts.map((a) => (
            <button key={a} type="button" className={a === zloty ? "" : "secondary"} aria-pressed={a === zloty} onClick={() => setAmount(String(a))}>
              {a} zł
            </button>
          ))}
        </div>
        <label>
          {t.otherAmount}
          <input name="amount" type="number" inputMode="numeric" min={min} max={max} step={1} required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <p className="muted small" aria-live="polite">{fits ? format(t.preview, { date: until }) : format(t.errors.amount, { min, max })}</p>
      </fieldset>
      <label>
        {t.name}
        <input name="name" maxLength={30} required autoComplete="nickname" defaultValue={state.values?.name} />
      </label>
      <label>
        {t.email}
        <input name="email" type="email" required autoComplete="email" defaultValue={state.values?.email} />
        <span className="muted small">{t.emailHint}</span>
      </label>
      <label className="check">
        <input type="checkbox" name="consent" required />
        <span>{consent}</span>
      </label>
      <p className="muted small">
        <LinkedText text={legal.payTerms} href="/regulamin" label={legal.termsLinkGenitive} newTab />
      </p>
      {state.error && <p className="error" role="alert">{format(t.errors[state.error], { min, max })}</p>}
      <button type="submit" disabled={pending || !fits}>{pending ? t.opening : format(t.pay, { amount: fits ? zloty : "" })}</button>
      <p className="muted small">{t.how}</p>
    </form>
  );
}
