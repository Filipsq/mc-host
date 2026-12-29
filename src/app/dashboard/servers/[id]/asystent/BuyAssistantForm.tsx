"use client";

import { useActionState } from "react";
import { buyAssistantAction } from "../../actions";
import PayBadges from "@/components/PayBadges";
import CashbillButton from "@/components/CashbillButton";
import PaymentConsent from "@/components/PaymentConsent";
import AdminTestBuy from "@/components/AdminTestBuy";
import type { Messages } from "@/i18n/messages";

/** One thing to buy: a level or a top-up. `value` is what buyAssistantAction reads. */
export type BuyOption = { value: string; name: string; price: string; lines: string[] };

export type BuyProps = {
  serverId: string;
  billing: Messages["billing"];
  legal: Messages["legal"];
  errors: Messages["server"]["errors"];
  cashbill: boolean; // BLIK and transfers through CashBill get their own button; cards go to Stripe (method=card)
  adminTest?: boolean;
};

type Props = BuyProps & {
  options: BuyOption[];
  selected: string; // the option picked at first
  note: string;
  button: string;
};

/** Buys the AI assistant: one of its levels, or a top-up of its limit. */
export default function BuyAssistantForm({ serverId, options, selected, note, button, billing, legal, errors, cashbill, adminTest }: Props) {
  const [state, action, pending] = useActionState(buyAssistantAction.bind(null, serverId), {});
  return (
    <form action={action} className="stack">
      <div className="assistant-options">
        {options.map((o) => (
          <label key={o.value} className="choice plan-choice">
            <input type="radio" name="buy" value={o.value} defaultChecked={o.value === selected} />
            <span className="stack-tight">
              <span className="assistant-option-head">
                <strong>{o.name}</strong>
                <strong className="assistant-option-price">{o.price}</strong>
              </span>
              {o.lines.map((line) => (
                <span key={line} className="muted small">
                  {line}
                </span>
              ))}
            </span>
          </label>
        ))}
      </div>
      <p className="muted small">{note}</p>
      <p className="muted small">{cashbill ? billing.methodsSplit : billing.methods}</p>
      <PaymentConsent legal={legal} />
      {state.error && <p className="error">{errors[state.error]}</p>}
      <div className="pay-buttons">
        <button type="submit" className="pay-button" {...(cashbill && { name: "method", value: "card" })} disabled={pending}>
          <span className="pay-label">{pending ? billing.redirecting : button}</span>
          <PayBadges method={cashbill ? "cards" : "main"} />
        </button>
        {cashbill && <CashbillButton t={billing} disabled={pending} />}
      </div>
      <AdminTestBuy show={adminTest} pending={pending} t={billing} />
    </form>
  );
}
