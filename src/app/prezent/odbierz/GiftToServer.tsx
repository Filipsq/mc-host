"use client";

import { useState } from "react";
import type { Plan } from "@prisma/client";
import { format, type Messages } from "@/i18n/messages";
import { creditStart } from "@/lib/creditStart";
import { planById } from "@/lib/plans";
import { redeemGiftAction } from "../actions";

type Props = {
  code: string;
  gift: { plan: Plan; days: number };
  servers: { id: string; name: string; plan: Plan; paidUntil: number | null }[];
  now: number;
  locale: string;
  plans: Messages["plans"];
  t: Messages["gifts"];
};

/** Adds the gift to a server of the user's, after saying what it does to it; a smaller plan has to be agreed to. */
export default function GiftToServer({ code, gift, servers, now, locale, plans, t }: Props) {
  const [id, setId] = useState(servers[0].id);
  const server = servers.find((s) => s.id === id) ?? servers[0];
  const start = creditStart({ plan: server.plan, paidUntil: server.paidUntil === null ? null : new Date(server.paidUntil) }, gift.plan, new Date(now));
  const until = new Date(start.getTime() + gift.days * 24 * 60 * 60 * 1000).toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" });
  const from = planById(server.plan);
  const to = planById(gift.plan);
  const vars = { from: plans[from.id], fromGb: from.ramGb, to: plans[to.id], toGb: to.ramGb, date: until };
  const smaller = to.ramGb < from.ramGb;
  return (
    <form action={redeemGiftAction} className="card stack">
      <h2>{t.redeemExisting}</h2>
      <input type="hidden" name="code" value={code} />
      <label>
        {t.pickServer}
        <select name="server" value={id} onChange={(e) => setId(e.target.value)}>
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {format(t.serverOption, { server: s.name, plan: plans[s.plan] })}
            </option>
          ))}
        </select>
      </label>
      <p className={smaller ? "notice warn" : "notice"}>{format(from.id === to.id ? t.previewSame : smaller ? t.previewSmaller : t.previewBigger, vars)}</p>
      {smaller && (
        <label className="check" key={id}>
          <input type="checkbox" name="smaller" required />
          <span>{format(t.agreeSmaller, vars)}</span>
        </label>
      )}
      <div>
        <button type="submit" className="secondary">{t.addButton}</button>
      </div>
    </form>
  );
}
