"use client";

import { useEffect, useState } from "react";
import type { Plan } from "@prisma/client";
import { format } from "@/i18n/messages";
import type { Currency } from "@/i18n/config";
import { dayPrice, formatPrice } from "@/lib/plans";
import { DEFAULT_PERIOD, PERIODS, periodPrice, type PeriodDays } from "@/lib/periods";
import type { AddonId } from "@/lib/addons";
import { salePrice } from "@/lib/blackFriday";
import DomainCheck from "./DomainCheck";
import type { Messages } from "@/i18n/messages";

export type PlanOption = { id: Plan; name: string; summary: string; monthly: number; disabledNote?: string };
export type AddonOption = { id: AddonId; name: string; hint: string; monthly: number };

type Props = {
  plans: PlanOption[];
  defaultPlan: Plan;
  /** The period ticked to start with (e.g. a week from the queue window's "skip the wait"). */
  defaultDays?: PeriodDays;
  /** A plan picked elsewhere on the page (the players slider); the picker follows it. */
  plan?: Plan;
  periodLabels: { days: string; off: string }; // "{days} days", "−{n}%"
  labels: { plan: string; period: string; total: string; perDay?: string }; // perDay: "{price} a day"
  formatMoney: { locale: string; currency: string };
  onPlanChange?: (plan: Plan) => void;
  /** The total to pay as text (null on the free plan), for a pay button shown elsewhere. */
  onDaysChange?: (days: PeriodDays) => void;
  onTotalChange?: (total: string | null) => void;
  /** Paid add-ons ticked on top of a paid plan; submitted as `addons`, and counted in the total. */
  addons?: {
    options: AddonOption[];
    initial: AddonId[];
    labels: { title: string; hint: string; price: string }; // price: "+{price} / 30 days"
    onChange?: (ticked: AddonId[]) => void;
    /** Asked when the own domain is ticked (left out where the server already has it). */
    domainCheck?: Messages["paidAddons"]["domainCheck"];
  };
  /**
   * A sale, code or offer that checkout takes off: prices shown with `percent` off, and `note` under the total.
   * `monthOnly`: off at most 30 days of the price (the renewal code).
   */
  sale?: { percent: number; note?: string; monthOnly?: boolean };
};

/** Radio cards for plan + period, with a live total. Submits `plan` and `days`. */
export default function PlanPicker({ plans, defaultPlan, defaultDays, plan: outside, periodLabels, labels, formatMoney, onPlanChange, onDaysChange, onTotalChange, addons, sale }: Props) {
  const [plan, setPlan] = useState<Plan>(defaultPlan);
  const [days, setDays] = useState<PeriodDays>(defaultDays ?? DEFAULT_PERIOD);
  useEffect(() => {
    if (outside) setPlan(outside);
  }, [outside]);
  const [ticked, setTicked] = useState<AddonId[]>(addons?.initial ?? []);
  const money = { format: (n: number) => formatPrice(n, formatMoney.currency as Currency, formatMoney.locale) };
  const selected = plans.find((p) => p.id === plan);
  const paid = plan !== "FREE";
  const extra = paid && addons ? addons.options.filter((o) => ticked.includes(o.id)).reduce((sum, o) => sum + o.monthly, 0) : 0;
  const month = selected ? Math.round((selected.monthly + extra) * 100) / 100 : 0;
  const full = paid && selected ? periodPrice(month, days) : null;
  const toPay = full === null || !sale ? full : sale.monthOnly && days > 30 ? Math.round((full - month + salePrice(month, sale.percent)) * 100) / 100 : salePrice(full, sale.percent);
  const total = toPay === null ? null : money.format(toPay);
  /** A price, crossed out next to its sale price while a sale runs. */
  const priced = (amount: number) =>
    sale && amount > 0 ? (
      <>
        <s className="muted">{money.format(amount)}</s> <strong className="sale-price">{money.format(salePrice(amount, sale.percent))}</strong>
      </>
    ) : (
      money.format(amount)
    );
  useEffect(() => onTotalChange?.(total), [total, onTotalChange]);

  return (
    <div className="stack">
      <fieldset className="stack">
        <legend>{labels.plan}</legend>
        <div className="plan-options">
          {plans.map((p) => (
            <label key={p.id} className={`choice plan-choice${p.disabledNote ? " disabled" : ""}`}>
              <input
                type="radio"
                name="plan"
                value={p.id}
                checked={plan === p.id}
                disabled={!!p.disabledNote}
                onChange={() => {
                  setPlan(p.id);
                  onPlanChange?.(p.id);
                }}
              />
              <span className="stack-tight">
                <strong>{p.name}</strong>
                <span>
                  {priced(p.monthly)}
                  {labels.perDay && p.monthly > 0 && (
                    <span className="muted small"> · {format(labels.perDay, { price: money.format(dayPrice(sale ? salePrice(p.monthly, sale.percent) : p.monthly)) })}</span>
                  )}
                </span>
                <span className="muted small">{p.disabledNote ?? p.summary}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {paid ? (
        <fieldset className="stack">
          <legend>{labels.period}</legend>
          <div className="row" style={{ justifyContent: "flex-start" }}>
            {PERIODS.map((p) => (
              <label key={p.days} className="choice">
                <input type="radio" name="days" value={p.days} checked={days === p.days} onChange={() => { setDays(p.days); onDaysChange?.(p.days); }} />
                {format(periodLabels.days, { days: p.days })}
                {p.discount > 0 && <span className="off">{format(periodLabels.off, { n: p.discount })}</span>}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <input type="hidden" name="days" value={DEFAULT_PERIOD} />
      )}
      {paid && addons && addons.options.length > 0 && (
        <fieldset className="stack addon-picker">
          <legend>{addons.labels.title}</legend>
          <span className="muted small">{addons.labels.hint}</span>
          <div className="addon-options">
            {addons.options.map((o) => (
              <label key={o.id} className="choice addon-choice">
                <input
                  type="checkbox"
                  name="addons"
                  value={o.id}
                  checked={ticked.includes(o.id)}
                  onChange={(e) => {
                    const next = e.target.checked ? [...ticked, o.id] : ticked.filter((x) => x !== o.id);
                    setTicked(next);
                    addons.onChange?.(next);
                  }}
                />
                <span className="stack-tight">
                  <strong>{o.name}</strong>
                  <span className="addon-price">{format(addons.labels.price, { price: money.format(o.monthly) })}</span>
                  <span className="muted small">{o.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {addons.domainCheck && ticked.includes("domain") && addons.options.some((o) => o.id === "domain") && <DomainCheck t={addons.domainCheck} />}
        </fieldset>
      )}
      {paid && selected && (
        <p className="total">
          {labels.total}: {sale && full !== null && <s className="muted">{money.format(full)}</s>} <strong>{total}</strong>
        </p>
      )}
      {paid && sale?.note && <p className="notice sale-note">{sale.note}</p>}
    </div>
  );
}
