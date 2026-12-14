"use client";

import { useActionState } from "react";
import { buyAssistantAction } from "../../actions";
import PayBadges from "@/components/PayBadges";
import CashbillButton from "@/components/CashbillButton";
import PaymentConsent from "@/components/PaymentConsent";
import AdminTestBuy from "@/components/AdminTestBuy";
import { format, type Messages } from "@/i18n/messages";

type Props = {
  serverId: string;
  price: string;
  days: number;
  again: boolean; // already bought: this adds days and budget
  t: Messages["assistant"];
  billing: Messages["billing"];
  legal: Messages["legal"];
  errors: Messages["server"]["errors"];
  cashbill: boolean; // BLIK and transfers through CashBill get their own button; cards go to Stripe (method=card)
  adminTest?: boolean;
};

/** Buys the AI assistant for `days`, like an own domain on a free server. */
export default function BuyAssistantForm({ serverId, price, days, again, t, billing, legal, errors, cashbill, adminTest }: Props) {
  const [state, action, pending] = useActionState(buyAssistantAction.bind(null, serverId), {});
  return (
    <form action={action} className="stack">
      <p>
        <strong>{format(again ? t.buyMore : t.buyTitle, { price, days })}</strong>
      </p>
      <p className="muted small">{t.buyNote}</p>
      <p className="muted small">{cashbill ? billing.methodsSplit : billing.methods}</p>
      <PaymentConsent legal={legal} />
      {state.error && <p className="error">{errors[state.error]}</p>}
      <div className="pay-buttons">
        <button type="submit" className="pay-button" {...(cashbill && { name: "method", value: "card" })} disabled={pending}>
          <span className="pay-label">{pending ? billing.redirecting : t.buy}</span>
          <PayBadges method={cashbill ? "cards" : "main"} />
        </button>
        {cashbill && <CashbillButton t={billing} disabled={pending} />}
      </div>
      <AdminTestBuy show={adminTest} pending={pending} t={billing} />
    </form>
  );
}
