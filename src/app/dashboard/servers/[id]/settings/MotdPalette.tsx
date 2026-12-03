"use client";

import type { RefObject } from "react";
import type { Messages } from "@/i18n/messages";
import { MOTD_COLORS, MOTD_RAW_MAX, motdVisible } from "@/lib/motd";
import { GRADIENT_PRESETS, toCode } from "@/lib/tools/colorText";

const STYLES = [
  ["l", "bold", "B"],
  ["o", "italic", "I"],
  ["n", "underline", "U"],
  ["m", "strike", "S"],
  ["k", "obfuscated", "?"],
  ["r", "reset", "R"],
] as const;

// Legacy gradients only read well with a few colours, so the panel offers the clearest ones.
const PANEL_GRADIENTS = GRADIENT_PRESETS.filter((p) => ["ogien", "ocean", "toksyczny", "fiolet", "tecza"].includes(p.id));

type Props = {
  t: Messages["settings"]["motdPalette"];
  input: RefObject<HTMLInputElement | null>;
  motd: string;
  setMotd: (v: string) => void;
};

/** Buttons under the description field: a click puts the & code where the cursor is. */
export default function MotdPalette({ t, input, motd, setMotd }: Props) {
  const insert = (code: string) => {
    const el = input.current;
    const at = el?.selectionStart ?? motd.length;
    const end = el?.selectionEnd ?? at;
    const next = (motd.slice(0, at) + code + motd.slice(end)).slice(0, MOTD_RAW_MAX);
    setMotd(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + code.length, at + code.length);
    });
  };
  const visible = motdVisible(motd);

  return (
    <div className="motd-palette">
      <div className="motd-swatches" role="group" aria-label={t.colors}>
        {Object.entries(MOTD_COLORS).map(([code, color]) => (
          <button
            key={code}
            type="button"
            className="motd-swatch"
            style={{ background: color }}
            title={`&${code}`}
            aria-label={`${t.colors} &${code}`}
            onClick={() => insert(`&${code}`)}
          />
        ))}
      </div>
      <div className="motd-swatches" role="group" aria-label={t.formats}>
        {STYLES.map(([code, key, letter]) => (
          <button key={code} type="button" className="secondary small motd-style" title={`${t[key]} (&${code})`} aria-label={t[key]} onClick={() => insert(`&${code}`)}>
            <span className={`motd-style-${key}`}>{letter}</span>
          </button>
        ))}
      </div>
      <div className="motd-swatches" role="group" aria-label={t.gradient}>
        {PANEL_GRADIENTS.map((p) => {
          const code = toCode(visible, p.colors, "legacy");
          const fits = visible.length > 0 && code.length <= MOTD_RAW_MAX;
          return (
            <button
              key={p.id}
              type="button"
              className="tool-preset small"
              style={{ backgroundImage: `linear-gradient(90deg, ${p.colors.join(", ")})` }}
              disabled={!fits}
              title={fits ? t.gradient : t.gradientTooLong}
              aria-label={t.gradient}
              onClick={() => setMotd(code)}
            >
              Aa
            </button>
          );
        })}
        <a className="small" href="/narzedzia/kolorowy-tekst" target="_blank" rel="noopener">
          {t.more}
        </a>
      </div>
    </div>
  );
}
