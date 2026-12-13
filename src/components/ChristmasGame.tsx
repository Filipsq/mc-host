"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bell, Candy, ChevronRight, Gift, Moon, Snowflake, Star, TreePine, X } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import { CHRISTMAS_CODE, CHRISTMAS_DISCOUNT } from "@/lib/christmas";
import { copyText } from "@/lib/copyText";

const icons = [TreePine, Bell, Star, Snowflake, Moon, Candy];
const code = CHRISTMAS_CODE.toUpperCase();

function shuffle() {
  const cards = Array.from({ length: icons.length * 2 }, (_, i) => i % icons.length);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

export default function ChristmasGame({ t, signedIn }: { t: Messages["christmas"]; signedIn: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [cards, setCards] = useState<number[]>([]);
  const [open, setOpen] = useState<number[]>([]);
  const [pairs, setPairs] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [copied, setCopied] = useState(false);
  const won = pairs.length === icons.length;
  const vars = { percent: CHRISTMAS_DISCOUNT };

  useEffect(() => {
    if (open.length !== 2) return;
    const timer = setTimeout(() => setOpen([]), 950);
    return () => clearTimeout(timer);
  }, [open]);

  function flip(i: number) {
    if (open.length === 2 || open.includes(i) || pairs.includes(cards[i])) return;
    if (!open.length) return setOpen([i]);
    setMoves(moves + 1);
    if (cards[open[0]] !== cards[i]) return setOpen([...open, i]);
    setPairs([...pairs, cards[i]]);
    setOpen([]);
    if (pairs.length + 1 === icons.length) {
      try { localStorage.setItem("christmas-2026", code); } catch { /* The code is also shown below. */ }
    }
  }

  return (
    <>
      <button type="button" className="winter-play" onClick={() => {
        if (!cards.length) setCards(shuffle());
        dialog.current?.showModal();
      }}>
        <Gift size={18} aria-hidden /> {format(t.play, vars)} <ChevronRight size={16} aria-hidden />
      </button>
      <dialog ref={dialog} className="winter-game" aria-labelledby="winter-title">
        <div className="row">
          <h2 className="display" id="winter-title">{t.title}</h2>
          <button type="button" className="secondary small" aria-label={t.close} onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
        <p aria-live="polite">{won ? t.won : format(t.rules, vars)}</p>
        <div className="winter-board">
          {cards.map((value, i) => {
            const matched = pairs.includes(value);
            const shown = matched || open.includes(i);
            const Icon = shown ? icons[value] : Gift;
            return (
              <button key={i} type="button" className={matched ? "matched" : shown ? "revealed" : ""}
                aria-label={t.card + " " + (i + 1) + (shown ? ", " + t.symbols[value] : "")}
                aria-pressed={shown} aria-disabled={shown || open.length === 2} onClick={() => flip(i)}>
                <Icon size={28} aria-hidden />
              </button>
            );
          })}
        </div>
        <p className="row small" aria-live="polite"><strong>{t.pairs} {pairs.length}/{icons.length}</strong><span>{t.moves} {moves}</span></p>
        {won && <div className="stack">
          <div className="row"><code>{code}</code>
            <button type="button" className="secondary small" onClick={async () => setCopied(await copyText(code))}>{copied ? t.copied : t.copy}</button>
          </div>
          <Link className="button" href={signedIn ? "/dashboard/new?kod=" + code : "/signup"}>{signedIn ? t.use : t.signup}</Link>
          <button type="button" className="secondary small" onClick={() => {
            setCards(shuffle());
            setPairs([]);
            setMoves(0);
            setCopied(false);
          }}>{t.again}</button>
        </div>}
        <p className="muted small">{t.terms}</p>
      </dialog>
    </>
  );
}
