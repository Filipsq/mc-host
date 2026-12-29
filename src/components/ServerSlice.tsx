"use client";

import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent } from "react";
import { ChevronDown, X } from "lucide-react";
import CopyButton from "@/components/CopyButton";
import type { Messages } from "@/i18n/messages";
import { OWN_SERVER_CLIP_END, OWN_SERVER_GAMES, type LaunchPhase } from "@/lib/ownServer";

const GAMES = OWN_SERVER_GAMES;
const endOf = (game: number) => GAMES[game + 1]?.from ?? OWN_SERVER_CLIP_END;

/** The slanted cut in the home page's hero with our own server behind it.
 *  With a mouse it slides over most of the hero once the pointer rests on it, and
 *  back when the pointer leaves; a pointer only passing by just nudges it. A tap,
 *  a click or Enter opens it too. On phones it's a slanted band under the hero that
 *  unfolds (globals.css, "Our own server"). The clip is fetched only when it opens;
 *  the list of games follows it, and pointing at a game keeps the clip there. */
export default function ServerSlice({ t, phase, address, copy, copied }: {
  t: Messages["home"]["ownServer"];
  phase: LaunchPhase;
  address: string;
  copy: string;
  copied: string;
}) {
  const [open, setOpen] = useState(false);
  const [near, setNear] = useState(false);
  const [clip, setClip] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [game, setGame] = useState(-1); // -1: the clip shows the whole hub
  const picked = useRef(-1);
  const root = useRef<HTMLElement>(null);
  const handle = useRef<HTMLButtonElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const timer = useRef(0);
  // Where the pointer last rested and when it came in, to tell "stopped here" from "passing by".
  const rest = useRef({ x: 0, y: 0, since: 0 });

  const show = () => {
    clearTimeout(timer.current);
    setOpen(true);
    const data = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches && !data?.saveData) setClip(true);
  };
  const hide = () => {
    clearTimeout(timer.current);
    picked.current = -1;
    setOpen(false);
    setNear(false);
  };
  const pick = (i: number) => {
    if (picked.current === i) return;
    picked.current = i;
    setGame(i);
    const v = video.current;
    if (v && (v.currentTime < GAMES[i].from || v.currentTime >= endOf(i))) v.currentTime = GAMES[i].from;
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  // Plays from the start on every opening and goes round; the list shows which game is on.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (!open) {
      v.pause();
      return;
    }
    v.currentTime = picked.current < 0 ? 0 : GAMES[picked.current].from;
    v.play().catch(() => {});
    let raf = requestAnimationFrame(function tick() {
      const i = picked.current;
      if (i >= 0) {
        if (!v.seeking && (v.currentTime < GAMES[i].from || v.currentTime >= endOf(i) - 0.06)) v.currentTime = GAMES[i].from;
      } else if (!v.paused) {
        setGame(GAMES.findLastIndex((g) => v.currentTime >= g.from));
      }
      raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [open, clip]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (root.current?.contains(document.activeElement)) handle.current?.focus({ preventScroll: true });
      hide();
    };
    const onDown = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) hide();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  // On phones the band unfolds on a tap only.
  const hovers = (e: PointerEvent) => e.pointerType === "mouse" && matchMedia("(min-width: 1101px)").matches;

  const onMove = (e: PointerEvent) => {
    // Scrolling the slice under a still mouse sends moves of 0 px: not a wish to see it.
    if (!hovers(e) || (!e.movementX && !e.movementY)) return;
    if (open) {
      clearTimeout(timer.current);
      return;
    }
    const now = performance.now();
    if (!near) {
      setNear(true);
      rest.current = { x: e.clientX, y: e.clientY, since: now };
    } else if (Math.hypot(e.clientX - rest.current.x, e.clientY - rest.current.y) < 8) {
      return;
    }
    rest.current = { ...rest.current, x: e.clientX, y: e.clientY };
    clearTimeout(timer.current);
    // Opens when the pointer slows down, or after half a second of moving about inside.
    timer.current = window.setTimeout(show, Math.max(0, Math.min(160, rest.current.since + 500 - now)));
  };
  const onLeave = (e: PointerEvent) => {
    if (!hovers(e)) return;
    clearTimeout(timer.current);
    if (!open) setNear(false);
    else timer.current = window.setTimeout(hide, 220);
  };
  const onBlur = (e: FocusEvent) => {
    if (open && e.relatedTarget && !root.current?.contains(e.relatedTarget)) hide();
  };

  return (
    <section ref={root} className="slice" data-state={open ? "open" : near ? "near" : "rest"} aria-label={t.label} onBlur={onBlur}>
      <div className="slice-slide" onPointerMove={onMove} onPointerLeave={onLeave}>
        {/* The fox and its sign stand in front of the cut, so they stick out over its edge. */}
        <button ref={handle} type="button" className="slice-handle" aria-expanded={open} aria-controls="slice-more" aria-label={t.open} onClick={() => (open ? hide() : show())}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="slice-fox" src="/serwer/lis.webp" alt="" width={480} height={476} />
          <span className="slice-words">
            <span className="slice-psst">{t.psst}</span>
            <span className="slice-tag">{t.phases[phase].tag}</span>
          </span>
          <ChevronDown className="slice-chevron" size={22} aria-hidden />
        </button>
        <div className="slice-panel" onClick={open ? undefined : show}>
          <span className="slice-edge" aria-hidden />
          <div className="slice-more" id="slice-more" inert={!open}>
            <div className="slice-inner">
              <div className="slice-show" aria-hidden>
                {clip && (
                  <video ref={video} className={playing ? "on" : undefined} muted loop playsInline preload="auto" onPlaying={() => setPlaying(true)}>
                    <source src="/serwer/przelot.webm" type='video/webm; codecs="av01.0.04M.08"' />
                    <source src="/serwer/przelot.mp4" type="video/mp4" />
                  </video>
                )}
              </div>
              <div className="slice-copy">
                <p className="slice-status">{t.phases[phase].status}</p>
                <h2 className="slice-logo">{t.title}</h2>
                <p className="slice-text">{t.text}</p>
                <ul className="slice-games" onPointerLeave={(e) => { if (e.pointerType === "mouse") picked.current = -1; }}>
                  {GAMES.map((g, i) => (
                    <li key={g.id}>
                      <button
                        type="button"
                        className="slice-game"
                        style={{ "--c": g.color } as CSSProperties}
                        aria-current={i === game || undefined}
                        onPointerEnter={(e) => { if (e.pointerType === "mouse") pick(i); }}
                        onClick={() => pick(i)}
                      >
                        <strong>{t.games[g.id].name}</strong>
                        <span>{t.games[g.id].text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="slice-extra">{t.more}</p>
                <div className="slice-address">
                  <span className="slice-address-label">{t.address}</span>
                  <span className="slice-address-row">
                    <code>{address}</code>
                    <CopyButton text={address} label={copy} copiedLabel={copied} />
                  </span>
                </div>
              </div>
              <button type="button" className="slice-close" aria-label={t.close} onClick={() => { handle.current?.focus({ preventScroll: true }); hide(); }}>
                <X size={20} aria-hidden />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
