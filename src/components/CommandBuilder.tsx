"use client";

import { useState } from "react";
import { Plus, Send, X } from "lucide-react";
import CopyButton from "@/components/CopyButton";
import {
  COLOR_NAMES,
  EFFECTS,
  ENCHANTMENTS,
  GIVE_VERSIONS,
  GIVE_VERSION_NAMES,
  ITEMS,
  TEXT_COLORS,
  effectCommand,
  giveCommand,
  tellrawCommand,
  titleCommands,
  type GiveVersion,
  type StyledText,
} from "@/lib/tools/commands";

type Kind = "give" | "tellraw" | "title" | "effect";
const KINDS: [Kind, string][] = [
  ["give", "Przedmiot (/give)"],
  ["tellraw", "Wiadomość (/tellraw)"],
  ["title", "Napis na ekranie (/title)"],
  ["effect", "Efekt (/effect)"],
];

const TARGETS: [string, string][] = [
  ["@p", "Najbliższy gracz (@p)"],
  ["@a", "Wszyscy gracze (@a)"],
  ["@s", "Ja (@s)"],
  ["@r", "Losowy gracz (@r)"],
];

function TextField({ label, value, onChange, max = 120 }: { label: string; value: StyledText; onChange: (v: StyledText) => void; max?: number }) {
  return (
    <div className="cmd-text">
      <label className="stack-tight">
        {label}
        <input value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} maxLength={max} />
      </label>
      <label className="stack-tight">
        Kolor
        <select value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} style={{ color: COLOR_NAMES[value.color as keyof typeof COLOR_NAMES]?.[1] }}>
          {TEXT_COLORS.map((c) => (
            <option key={c} value={c} style={{ color: COLOR_NAMES[c][1], background: "#141a22" }}>
              {COLOR_NAMES[c][0]}
            </option>
          ))}
        </select>
      </label>
      <label className="choice cmd-bold">
        <input type="checkbox" checked={!!value.bold} onChange={(e) => onChange({ ...value, bold: e.target.checked })} /> Pogrubienie
      </label>
    </div>
  );
}

type Props = {
  /** In the panel: runs the lines on the server. Without it the tool only copies. */
  onSend?: (line: string) => Promise<boolean>;
  /** The server's Minecraft version, to pick the /give format; null when unknown or latest. */
  version?: GiveVersion;
};

/** Form → ready Java command. On the public page the command is copied, in the console it is sent. */
export default function CommandBuilder({ onSend, version: initialVersion = "1.21.5" }: Props) {
  const [kind, setKind] = useState<Kind>("give");
  const [target, setTarget] = useState("@p");
  const [version, setVersion] = useState<GiveVersion>(initialVersion);
  const [sent, setSent] = useState<boolean | null>(null);
  const [sending, setSending] = useState(false);

  // /give
  const [item, setItem] = useState("diamond_sword");
  const [count, setCount] = useState(1);
  const [name, setName] = useState<StyledText>({ text: "Miecz Króla", color: "gold", bold: true });
  const [lore, setLore] = useState<StyledText[]>([{ text: "Tylko dla najlepszych", color: "gray" }]);
  const [ench, setEnch] = useState<{ id: string; level: number }[]>([{ id: "sharpness", level: 5 }]);
  const [unbreakable, setUnbreakable] = useState(false);
  // /tellraw
  const [message, setMessage] = useState<StyledText[]>([
    { text: "[Serwer] ", color: "gold", bold: true },
    { text: "Witaj na serwerze!", color: "white" },
  ]);
  // /title
  const [title, setTitle] = useState<StyledText>({ text: "Witaj!", color: "gold", bold: true });
  const [subtitle, setSubtitle] = useState<StyledText>({ text: "Miłej gry", color: "yellow" });
  const [stay, setStay] = useState(3);
  // /effect
  const [effect, setEffect] = useState("speed");
  const [seconds, setSeconds] = useState(60);
  const [infinite, setInfinite] = useState(false);
  const [level, setLevel] = useState(1);
  const [hide, setHide] = useState(false);

  const lines =
    kind === "give"
      ? [giveCommand({ target, item, count, name, lore, enchantments: ench, unbreakable }, version)]
      : kind === "tellraw"
        ? [tellrawCommand(target, message)]
        : kind === "title"
          ? titleCommands({ target, title, subtitle, fadeIn: 0.5, stay, fadeOut: 1 })
          : [effectCommand(target, effect, infinite ? "infinite" : seconds, level, hide)];
  // In chat a command starts with "/"; the console takes it without.
  const shown = onSend ? lines.join("\n") : lines.map((l) => "/" + l).join("\n");
  const tooLongForChat = !onSend && lines.some((l) => l.length + 1 > 256);
  // The panel's console takes up to 500 characters per command (agent/main.go).
  const tooLongForConsole = !!onSend && lines.some((l) => l.length > 500);

  const send = async () => {
    if (!onSend) return;
    setSending(true);
    let ok = true;
    for (const l of lines) if (!(await onSend(l))) ok = false;
    setSending(false);
    setSent(ok);
    setTimeout(() => setSent(null), 2500);
  };

  return (
    <div className="stack tool cmd-builder">
      <div className="row" role="group" aria-label="Rodzaj komendy" style={{ justifyContent: "flex-start" }}>
        {KINDS.map(([k, label]) => (
          <button key={k} type="button" className="option small" aria-pressed={kind === k} onClick={() => setKind(k)}>
            {label}
          </button>
        ))}
      </div>

      <div className="card stack">
        <div className="tool-grid">
          <label className="stack-tight">
            Dla kogo
            <input list="cmd-targets" value={target} onChange={(e) => setTarget(e.target.value)} maxLength={120} placeholder="@p albo nick" />
            <datalist id="cmd-targets">
              {TARGETS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </datalist>
          </label>
          {kind === "give" && (
            <label className="stack-tight">
              Wersja Minecrafta
              <select value={version} onChange={(e) => setVersion(e.target.value as GiveVersion)}>
                {GIVE_VERSIONS.map((v) => (
                  <option key={v} value={v}>
                    {GIVE_VERSION_NAMES[v]}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {kind === "give" && (
          <>
            <div className="tool-grid">
              <label className="stack-tight">
                Przedmiot
                <input list="cmd-items" value={item} onChange={(e) => setItem(e.target.value)} maxLength={80} spellCheck={false} />
                <datalist id="cmd-items">
                  {ITEMS.map(([id, pl]) => (
                    <option key={id} value={id}>
                      {pl}
                    </option>
                  ))}
                </datalist>
              </label>
              <label className="stack-tight">
                Ile sztuk
                <input type="number" min={1} max={6400} value={count} onChange={(e) => setCount(Number(e.target.value))} />
              </label>
            </div>
            <TextField label="Nazwa przedmiotu" value={name} onChange={setName} />
            <fieldset className="stack-tight">
              <legend>Opis pod nazwą (lore)</legend>
              {lore.map((l, i) => (
                <div key={i} className="cmd-row">
                  <TextField label={`Linia ${i + 1}`} value={l} onChange={(v) => setLore((all) => all.map((x, j) => (j === i ? v : x)))} />
                  <button type="button" className="secondary small icon-only" aria-label={`Usuń linię ${i + 1}`} onClick={() => setLore((all) => all.filter((_, j) => j !== i))}>
                    <X size={14} aria-hidden />
                  </button>
                </div>
              ))}
              {lore.length < 6 && (
                <div>
                  <button type="button" className="secondary small" onClick={() => setLore((all) => [...all, { text: "", color: "gray" }])}>
                    <Plus size={14} aria-hidden /> Dodaj linię
                  </button>
                </div>
              )}
            </fieldset>
            <fieldset className="stack-tight">
              <legend>Zaklęcia</legend>
              {ench.map((e, i) => (
                <div key={i} className="cmd-row">
                  <select value={e.id} onChange={(ev) => setEnch((all) => all.map((x, j) => (j === i ? { ...x, id: ev.target.value } : x)))} aria-label={`Zaklęcie ${i + 1}`}>
                    {ENCHANTMENTS.map(([id, pl, max]) => (
                      <option key={id} value={id}>
                        {pl} (max {max})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={255}
                    value={e.level}
                    className="cmd-level"
                    aria-label={`Poziom zaklęcia ${i + 1}`}
                    onChange={(ev) => setEnch((all) => all.map((x, j) => (j === i ? { ...x, level: Number(ev.target.value) } : x)))}
                  />
                  <button type="button" className="secondary small icon-only" aria-label={`Usuń zaklęcie ${i + 1}`} onClick={() => setEnch((all) => all.filter((_, j) => j !== i))}>
                    <X size={14} aria-hidden />
                  </button>
                </div>
              ))}
              {ench.length < 12 && (
                <div>
                  <button type="button" className="secondary small" onClick={() => setEnch((all) => [...all, { id: "unbreaking", level: 3 }])}>
                    <Plus size={14} aria-hidden /> Dodaj zaklęcie
                  </button>
                </div>
              )}
            </fieldset>
            <label className="choice">
              <input type="checkbox" checked={unbreakable} onChange={(e) => setUnbreakable(e.target.checked)} /> Niezniszczalny (nigdy się nie psuje)
            </label>
          </>
        )}

        {kind === "tellraw" && (
          <fieldset className="stack-tight">
            <legend>Wiadomość na czacie, kawałek po kawałku</legend>
            {message.map((m, i) => (
              <div key={i} className="cmd-row">
                <TextField label={`Część ${i + 1}`} value={m} onChange={(v) => setMessage((all) => all.map((x, j) => (j === i ? v : x)))} max={200} />
                {message.length > 1 && (
                  <button type="button" className="secondary small icon-only" aria-label={`Usuń część ${i + 1}`} onClick={() => setMessage((all) => all.filter((_, j) => j !== i))}>
                    <X size={14} aria-hidden />
                  </button>
                )}
              </div>
            ))}
            {message.length < 6 && (
              <div>
                <button type="button" className="secondary small" onClick={() => setMessage((all) => [...all, { text: "", color: "white" }])}>
                  <Plus size={14} aria-hidden /> Dodaj część w innym kolorze
                </button>
              </div>
            )}
          </fieldset>
        )}

        {kind === "title" && (
          <>
            <TextField label="Duży napis" value={title} onChange={setTitle} max={60} />
            <TextField label="Mniejszy napis pod spodem" value={subtitle} onChange={setSubtitle} max={80} />
            <label className="stack-tight">
              Ile sekund ma być widoczny
              <input type="number" min={1} max={60} value={stay} onChange={(e) => setStay(Number(e.target.value))} />
            </label>
          </>
        )}

        {kind === "effect" && (
          <div className="tool-grid">
            <label className="stack-tight">
              Efekt
              <select value={effect} onChange={(e) => setEffect(e.target.value)}>
                {EFFECTS.map(([id, pl]) => (
                  <option key={id} value={id}>
                    {pl}
                  </option>
                ))}
              </select>
            </label>
            <label className="stack-tight">
              Poziom
              <input type="number" min={1} max={255} value={level} onChange={(e) => setLevel(Number(e.target.value))} />
            </label>
            <label className="stack-tight">
              Czas w sekundach
              <input type="number" min={1} max={1000000} value={seconds} disabled={infinite} onChange={(e) => setSeconds(Number(e.target.value))} />
            </label>
            <label className="choice">
              <input type="checkbox" checked={infinite} onChange={(e) => setInfinite(e.target.checked)} /> Bez końca
            </label>
            <label className="choice">
              <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} /> Bez bąbelków
            </label>
          </div>
        )}
      </div>

      <div className="card stack">
        <div className="row">
          <strong>{lines.length > 1 ? "Gotowe komendy (po kolei)" : "Gotowa komenda"}</strong>
          <span className="row">
            <CopyButton text={shown} label="Kopiuj" copiedLabel="Skopiowano" />
            {onSend && (
              <button type="button" className="small" onClick={send} disabled={sending || tooLongForConsole}>
                <Send size={14} aria-hidden /> {sending ? "Wysyłam…" : sent === true ? "Wysłano" : sent === false ? "Nie wyszło" : "Wyślij na serwer"}
              </button>
            )}
          </span>
        </div>
        <textarea className="tool-output" readOnly value={shown} rows={Math.min(6, lines.length + 2)} onFocus={(e) => e.currentTarget.select()} />
        {tooLongForConsole && (
          <p className="error small">Komenda ma ponad 500 znaków, a konsola w panelu przyjmuje do 500. Skróć nazwę, opis albo listę zaklęć.</p>
        )}
        {tooLongForChat && (
          <p className="muted small">
            Komenda ma ponad 256 znaków, więc nie zmieści się na czacie. Wklej ją do bloku poleceń albo do konsoli serwera (bez ukośnika na
            początku).
          </p>
        )}
      </div>
    </div>
  );
}
