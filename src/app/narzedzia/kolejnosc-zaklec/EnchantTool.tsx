"use client";

import { useMemo, useState } from "react";
import { ITEM_KINDS, conflicts, enchantsFor, planEnchants, roman, xpForLevel, type ItemKind } from "@/lib/tools/enchantOrder";

export default function EnchantTool() {
  const [kind, setKind] = useState<ItemKind>("sword");
  const [picked, setPicked] = useState<Record<string, number>>({ sharpness: 5, unbreaking: 3, mending: 1 });
  const list = enchantsFor(kind);
  const itemName = ITEM_KINDS.find(([k]) => k === kind)?.[1] ?? "Przedmiot";

  const picks = useMemo(
    () => Object.entries(picked).filter(([id]) => list.some((e) => e.id === id)).map(([id, level]) => ({ id, level })),
    [picked, list],
  );
  const plan = useMemo(() => planEnchants(picks, itemName), [picks, itemName]);

  const toggle = (id: string, max: number) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[id]) delete next[id];
      else next[id] = max;
      return next;
    });

  return (
    <div className="stack tool">
      <div className="card stack">
        <label className="stack-tight">
          Przedmiot
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as ItemKind);
              setPicked({ unbreaking: 3, mending: 1 });
            }}
          >
            {ITEM_KINDS.map(([k, name]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="stack-tight">
          <legend>Zaklęte książki, które masz (najwyżej 10)</legend>
          <div className="enchant-list">
            {list.map((e) => {
              const on = !!picked[e.id];
              const blocked = !on && picks.some((p) => conflicts(p.id, e.id));
              const full = !on && picks.length >= 10;
              return (
                <div key={e.id} className={`enchant-pick${on ? " on" : ""}`}>
                  <label className="choice">
                    <input type="checkbox" checked={on} disabled={blocked || full} onChange={() => toggle(e.id, e.max)} />
                    <span>
                      {e.name}
                      {blocked && <span className="muted small"> (wyklucza się z wybranym)</span>}
                    </span>
                  </label>
                  {on && e.max > 1 && (
                    <select
                      value={picked[e.id]}
                      aria-label={`Poziom: ${e.name}`}
                      onChange={(ev) => setPicked((p) => ({ ...p, [e.id]: Number(ev.target.value) }))}
                    >
                      {Array.from({ length: e.max }, (_, i) => i + 1).map((l) => (
                        <option key={l} value={l}>
                          {roman(l)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      </div>

      <div className="card stack tool-result" aria-live="polite">
        {!plan || plan.steps.length === 0 ? (
          plan?.tooExpensive ? (
            <p className="error">
              Tego zestawu nie da się zrobić w przetrwaniu: każda kolejność ma krok za 40 poziomów lub więcej („Zbyt drogie!”). Usuń jedną
              książkę albo zrób ją na stole do zaklęć.
            </p>
          ) : (
            <p className="muted">Zaznacz co najmniej jedną książkę.</p>
          )
        ) : (
          <>
            <div className="row">
              <strong className="tool-big">Razem {plan.total} poziomów</strong>
              <span className="muted small">ok. {xpForLevel(plan.total)} punktów doświadczenia, jeśli zaczynasz od zera</span>
            </div>
            <ol className="enchant-steps">
              {plan.steps.map((s, i) => (
                <li key={i}>
                  <span>
                    <span className="muted">{i + 1}.</span> Połóż <strong>{s.left}</strong> po lewej, a <strong>{s.right}</strong> po prawej
                  </span>
                  <span className="chip">{s.levels} poz.</span>
                </li>
              ))}
            </ol>
            <p className="muted small" style={{ margin: 0 }}>
              Kolejność kroków z połączonymi książkami nie ma znaczenia, byle przed krokiem, w którym ich używasz. Liczymy przedmiot bez
              zaklęć i bez wcześniejszych napraw na kowadle.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
