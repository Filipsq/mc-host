"use client";

import { useActionState, useState } from "react";
import { Coins } from "lucide-react";
import LinkedText from "@/components/legal/LinkedText";
import PayBadges from "@/components/PayBadges";
import CashbillButton from "@/components/CashbillButton";
import { format, type Messages } from "@/i18n/messages";
import { MCOIN_PACKS, packBonus } from "@/lib/mcoinPacks";
import { buyMcoinsAction } from "./actions";

type Props = {
  t: Messages["mcoins"];
  billing: Messages["billing"];
  legal: Messages["legal"];
  locale: string;
  cashbill: boolean; // BLIK and transfers through CashBill get their own button; cards go to Stripe (method=card)
  signedIn: boolean;
};

const BEST = "p100";

export default function McoinBuyForm({ t, billing, legal, locale, cashbill, signedIn }: Props) {
  const [state, action, pending] = useActionState(buyMcoinsAction, {});
  const [packId, setPackId] = useState("p10");
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: "PLN", maximumFractionDigits: 0 });
  const pack = MCOIN_PACKS.find((p) => p.id === packId) ?? MCOIN_PACKS[0];
  const buyLabel = format(t.buy, { n: pack.mcoins, price: money.format(pack.pln) });

  return (
    <form action={action} className="card stack">
      <h2>{t.packsTitle}</h2>
      <div className="mcoin-packs" role="radiogroup" aria-label={t.packsTitle}>
        {MCOIN_PACKS.map((p) => {
          const bonus = packBonus(p);
          return (
            <label key={p.id} className={`mcoin-pack${p.id === packId ? " selected" : ""}`}>
              <input type="radio" name="pack" value={p.id} checked={p.id === packId} onChange={() => setPackId(p.id)} />
              {p.id === BEST && <span className="ribbon">{t.best}</span>}
              <Coins size={28} aria-hidden className="mcoin-icon" />
              <strong className="mcoin-amount">{format(t.mcoins, { n: p.mcoins })}</strong>
              <span className="mcoin-price">{money.format(p.pln)}</span>
              <span className="mcoin-bonus">{bonus > 0 ? format(t.bonus, { n: bonus }) : "\u00a0"}</span>
            </label>
          );
        })}
      </div>

      {signedIn ? (
        <>
          <label className="mcoin-nick">
            <span>{t.nick}</span>
            <input name="nick" required minLength={3} maxLength={17} pattern="\.?[A-Za-z0-9_]{3,16}" placeholder={t.nickPlaceholder} autoComplete="off" spellCheck={false} />
            <span className="muted small">{t.nickHint}</span>
          </label>
          <p className="muted small">{cashbill ? t.methods : t.methodsOne}</p>
          <label className="check">
            <input name="consent" type="checkbox" required />
            <span>{t.consent}</span>
          </label>
          <p className="muted small">
            <LinkedText text={legal.payTerms} href="/regulamin" label={legal.termsLinkGenitive} newTab /> {t.minors}
          </p>
          {state.error && <p className="error">{t.errors[state.error]}</p>}
          <div className="pay-buttons">
            <button type="submit" className="pay-button" {...(cashbill && { name: "method", value: "card" })} disabled={pending}>
              <span className="pay-label">{pending ? t.redirecting : buyLabel}</span>
              <PayBadges method={cashbill ? "cards" : "main"} />
            </button>
            {cashbill && <CashbillButton t={billing} disabled={pending} />}
          </div>
        </>
      ) : null}
    </form>
  );
}
