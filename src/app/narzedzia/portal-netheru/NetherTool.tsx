"use client";

import { useState } from "react";
import CopyButton from "@/components/CopyButton";
import { toNether, toOverworld } from "@/lib/tools/geometry";

const num = (s: string) => (s.trim() === "" || s === "-" ? 0 : Math.trunc(Number(s)) || 0);

export default function NetherTool() {
  const [from, setFrom] = useState<"overworld" | "nether">("overworld");
  const [x, setX] = useState("1000");
  const [y, setY] = useState("70");
  const [z, setZ] = useState("-240");
  const out = from === "overworld" ? toNether(num(x), num(z)) : toOverworld(num(x), num(z));
  const where = from === "overworld" ? "Nether" : "Świat zwykły";
  const tp = `${out.x} ${num(y)} ${out.z}`;

  return (
    <div className="stack tool">
      <div className="row" role="group" aria-label="Skąd liczysz" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="option" aria-pressed={from === "overworld"} onClick={() => setFrom("overworld")}>
          Ze zwykłego świata do Netheru
        </button>
        <button type="button" className="option" aria-pressed={from === "nether"} onClick={() => setFrom("nether")}>
          Z Netheru do zwykłego świata
        </button>
      </div>
      <div className="card stack">
        <p className="muted small" style={{ margin: 0 }}>
          Współrzędne zobaczysz po wciśnięciu F3 (linia „XYZ”). Na telefonie włącz „Pokaż współrzędne” w ustawieniach świata.
        </p>
        <div className="tool-grid">
          {[
            ["X", x, setX],
            ["Y (wysokość)", y, setY],
            ["Z", z, setZ],
          ].map(([label, value, set]) => (
            <label key={label as string} className="stack-tight">
              {label as string}
              <input inputMode="numeric" value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value.replace(/[^\d-]/g, ""))} />
            </label>
          ))}
        </div>
      </div>
      <div className="card stack tool-result">
        <span className="muted">Zbuduj portal w miejscu: {where}</span>
        <strong className="tool-big">
          X {out.x} · Y {num(y)} · Z {out.z}
        </strong>
        <span className="row" style={{ justifyContent: "flex-start" }}>
          <code>/tp @s {tp}</code>
          <CopyButton text={`/tp @s ${tp}`} label="Kopiuj" copiedLabel="Skopiowano" />
        </span>
        <p className="muted small" style={{ margin: 0 }}>
          Gra łączy portal z najbliższym w promieniu 16 bloków w Netherze (128 w zwykłym świecie). Jeśli trafiasz do złego portalu, zbuduj
          nowy dokładnie w tym miejscu. Wysokość nie musi się zgadzać.
        </p>
      </div>
    </div>
  );
}
