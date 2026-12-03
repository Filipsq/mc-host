"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import CopyButton from "@/components/CopyButton";
import { MOTD_COLORS } from "@/lib/motd";
import {
  COLOR_FORMATS,
  GRADIENT_PRESETS,
  NO_DECORATIONS,
  PREFIX_STYLES,
  colorize,
  luckPermsCommand,
  nearestLegacy,
  prefixCode,
  smallCaps,
  toCode,
  type ColorFormat,
  type Decorations,
  type PrefixStyle,
} from "@/lib/tools/colorText";

const FORMAT_INFO: Record<ColorFormat, { name: string; where: string }> = {
  minimessage: {
    name: "MiniMessage",
    where: "Paper, LuckPerms z chatem MiniMessage, TAB, DecentHolograms, CMI, nowe pluginy. Najkrótszy kod.",
  },
  ampHex: { name: "&#rrggbb", where: "EssentialsX, CMI, DeluxeMenus, większość pluginów od 1.16." },
  ampX: { name: "&x&r&r&g&g&b&b", where: "Pluginy, które nie czytają &#, np. starsze czaty i Spigot." },
  sectionX: { name: "§x§r§r…", where: "Pliki, które czyta sama gra, np. tabliczki i księgi przez komendy." },
  legacy: { name: "16 kolorów (&a, &c…)", where: "Opis serwera w panelu i stare pluginy. Gradient zamienia się na najbliższe kolory." },
};

const PRESET_NAMES: Record<string, string> = {
  ogien: "Ogień",
  ocean: "Ocean",
  zloto: "Złoto",
  toksyczny: "Toksyczny",
  fiolet: "Fiolet",
  roz: "Róż",
  lod: "Lód",
  tecza: "Tęcza",
};

const STYLE_NAMES: Record<PrefixStyle, string> = { square: "[VIP]", dot: "VIP •", none: "VIP" };

const MAX_STOPS = 6;

/** Gradient and rank prefix maker with a live preview drawn in Minecraft's font. */
export default function ColorTextTool() {
  const [mode, setMode] = useState<"text" | "prefix">("text");
  const [text, setText] = useState("mchosting.pl");
  const [rank, setRank] = useState("VIP");
  const [group, setGroup] = useState("vip");
  const [style, setStyle] = useState<PrefixStyle>("square");
  const [stops, setStops] = useState<string[]>(GRADIENT_PRESETS[0].colors);
  const [format, setFormat] = useState<ColorFormat>("minimessage");
  const [deco, setDeco] = useState<Decorations>({ ...NO_DECORATIONS, bold: true });
  const [caps, setCaps] = useState(false);

  const shown = caps ? smallCaps(mode === "text" ? text : rank) : mode === "text" ? text : rank;
  const code = mode === "text" ? toCode(shown, stops, format, deco) : prefixCode(shown, stops, format, style, deco);
  const chars = colorize(shown, stops);
  const bracket = (s: string) => <span style={{ color: "#555555" }}>{s}</span>;

  const setStop = (i: number, v: string) => setStops((s) => s.map((c, j) => (j === i ? v.toUpperCase() : c)));
  const toggle = (k: keyof Decorations) => setDeco((d) => ({ ...d, [k]: !d[k] }));

  return (
    <div className="stack tool">
      <div className="row" role="group" aria-label="Co robisz" style={{ justifyContent: "flex-start" }}>
        <button type="button" className="option" aria-pressed={mode === "text"} onClick={() => setMode("text")}>
          Tekst z gradientem
        </button>
        <button type="button" className="option" aria-pressed={mode === "prefix"} onClick={() => setMode("prefix")}>
          Prefiks rangi
        </button>
      </div>

      <div className="card stack">
        {mode === "text" ? (
          <label className="stack-tight">
            Tekst
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={120} placeholder="Wpisz tekst" />
          </label>
        ) : (
          <div className="tool-grid">
            <label className="stack-tight">
              Nazwa rangi
              <input value={rank} onChange={(e) => setRank(e.target.value)} maxLength={24} placeholder="VIP" />
            </label>
            <label className="stack-tight">
              Grupa w LuckPerms
              <input value={group} onChange={(e) => setGroup(e.target.value)} maxLength={32} placeholder="vip" />
            </label>
            <fieldset className="stack-tight">
              <legend>Wygląd</legend>
              <div className="row" style={{ justifyContent: "flex-start" }}>
                {PREFIX_STYLES.map((s) => (
                  <button key={s} type="button" className="option small" aria-pressed={style === s} onClick={() => setStyle(s)}>
                    {STYLE_NAMES[s]}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        )}

        <fieldset className="stack-tight">
          <legend>Kolory</legend>
          <div className="tool-stops">
            {stops.map((c, i) => (
              <span key={i} className="tool-stop">
                <input type="color" value={c.toLowerCase()} onChange={(e) => setStop(i, e.target.value)} aria-label={`Kolor ${i + 1}`} />
                <input
                  className="tool-hex"
                  value={c}
                  onChange={(e) => setStop(i, e.target.value)}
                  maxLength={7}
                  aria-label={`Kod koloru ${i + 1}`}
                  spellCheck={false}
                />
                {stops.length > 1 && (
                  <button
                    type="button"
                    className="secondary small icon-only"
                    onClick={() => setStops((s) => s.filter((_, j) => j !== i))}
                    aria-label={`Usuń kolor ${i + 1}`}
                  >
                    <X size={14} aria-hidden />
                  </button>
                )}
              </span>
            ))}
            {stops.length < MAX_STOPS && (
              <button
                type="button"
                className="secondary small"
                onClick={() => setStops((s) => [...s, s.at(-1) ?? "#FFFFFF"])}
              >
                <Plus size={14} aria-hidden /> Dodaj kolor
              </button>
            )}
          </div>
          <div className="tool-presets">
            {GRADIENT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="tool-preset"
                onClick={() => setStops(p.colors)}
                style={{ backgroundImage: `linear-gradient(90deg, ${p.colors.join(", ")})` }}
              >
                {PRESET_NAMES[p.id]}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="stack-tight">
          <legend>Formatowanie</legend>
          <div className="row" style={{ justifyContent: "flex-start" }}>
            {(
              [
                ["bold", "Pogrubienie"],
                ["italic", "Kursywa"],
                ["underline", "Podkreślenie"],
                ["strike", "Przekreślenie"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="choice">
                <input type="checkbox" checked={deco[k]} onChange={() => toggle(k)} /> {label}
              </label>
            ))}
            <label className="choice">
              <input type="checkbox" checked={caps} onChange={() => setCaps((v) => !v)} /> sᴍᴀʟʟ ᴄᴀᴘs
            </label>
          </div>
        </fieldset>
      </div>

      <div className="tool-preview" aria-label="Podgląd">
        {mode === "prefix" && style === "square" && bracket("[")}
        {chars.map((c, i) => (
          <span
            key={i}
            style={{
              color: format === "legacy" ? MOTD_COLORS[nearestLegacy(c.color)] : c.color,
              fontWeight: deco.bold ? 700 : undefined,
              fontStyle: deco.italic ? "italic" : undefined,
              textDecoration: [deco.underline && "underline", deco.strike && "line-through"].filter(Boolean).join(" ") || undefined,
            }}
          >
            {c.char}
          </span>
        ))}
        {mode === "prefix" && style === "square" && bracket("]")}
        {mode === "prefix" && style === "dot" && bracket(" •")}
        {mode === "prefix" && <span style={{ color: "#FFFFFF" }}> Steve</span>}
        {mode === "prefix" && <span style={{ color: "#AAAAAA" }}>: hej!</span>}
      </div>
      {format === "legacy" && (
        <p className="muted small">Ten format ma tylko 16 kolorów, więc gradient zamienia się na najbliższe z nich.</p>
      )}

      <fieldset className="stack-tight">
        <legend>Gdzie wkleisz kod?</legend>
        <div className="tool-formats">
          {COLOR_FORMATS.map((f) => (
            <label key={f} className="choice">
              <input type="radio" name="format" checked={format === f} onChange={() => setFormat(f)} />
              <span className="stack-tight">
                <strong>{FORMAT_INFO[f].name}</strong>
                <span className="muted small">{FORMAT_INFO[f].where}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="card stack">
        <div className="row">
          <strong>Gotowy kod</strong>
          <span className="row">
            <span className="muted small">{code.length} znaków</span>
            <CopyButton text={code} label="Kopiuj" copiedLabel="Skopiowano" />
          </span>
        </div>
        <textarea className="tool-output" readOnly value={code} rows={3} onFocus={(e) => e.currentTarget.select()} />
        {mode === "prefix" && (
          <>
            <div className="row">
              <strong>Komenda LuckPerms (wpisz w konsoli)</strong>
              <CopyButton text={luckPermsCommand(group, code)} label="Kopiuj" copiedLabel="Skopiowano" />
            </div>
            <textarea className="tool-output" readOnly value={luckPermsCommand(group, code)} rows={2} onFocus={(e) => e.currentTarget.select()} />
            <p className="muted small">
              Grupę zakładasz raz komendą <code>lp creategroup {group || "vip"}</code>, a gracza dodajesz przez{" "}
              <code>lp user NICK parent add {group || "vip"}</code>. Prefiks pokaże się na czacie, jeśli masz plugin czatu, np. EssentialsX
              Chat albo LPC.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
