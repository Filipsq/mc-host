"use client";

import { ChevronDown, Users } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import { LimitEdit } from "./quickEdit";
import QuickPop from "./QuickPop";

type Props = {
  id: string;
  label: string; // "2 / 20"
  names: string[];
  /** Online too, but the server doesn't say who: it names only the first few. */
  others: number;
  /** The limit on players, for those who may change it. */
  limit: { value: number; max: number } | null;
  title: string;
  t: { quick: Messages["quick"]; errors: Messages["settings"]["errors"] };
};

/** Players online at the top of the panel: a click shows who plays, and the limit to change. */
export default function PlayersMenu({ id, label, names, others, limit, title, t }: Props) {
  return (
    <QuickPop
      className="chip chip-go"
      title={title}
      fallback={`/dashboard/servers/${id}/settings`}
      button={
        <>
          <Users size={15} aria-hidden /> {label} <ChevronDown size={15} aria-hidden />
        </>
      }
    >
      {(close) => (
        <>
          {names.length > 0 ? (
            <ul className="quick-pop-names">
              {names.map((n) => (
                <li key={n}>
                  <span className="dot online" aria-hidden /> {n}
                </li>
              ))}
              {others > 0 && <li className="muted">{t.quick.others.replace("{n}", String(others))}</li>}
            </ul>
          ) : (
            <p className="quick-pop-note muted small">{t.quick.nobody}</p>
          )}
          {limit && (
            <div className="quick-pop-links">
              <p className="quick-pop-title">{t.quick.labels.maxPlayers}</p>
              <LimitEdit id={id} value={limit.value} max={limit.max} running close={close} t={t} />
            </div>
          )}
        </>
      )}
    </QuickPop>
  );
}
