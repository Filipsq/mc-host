"use client";

import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";
import { ChevronDown, X } from "lucide-react";
import CopyButton from "@/components/CopyButton";
import type { Messages } from "@/i18n/messages";
import { LOWCY_ADDRESS, LOWCY_ZONE_COLORS, LOWCY_ZONE_STARTS } from "@/lib/lowcy";

const LAST = LOWCY_ZONE_STARTS.length - 1;

/** The slanted cut in the home page's hero with our own server, Łowcy, behind it.
 *  With a mouse it slides over most of the hero once the pointer rests on it, and
 *  back when the pointer leaves; a pointer only passing by just nudges it. A tap,
 *  a click or Enter opens it too. On phones it's a slanted band under the hero that
 *  unfolds (globals.css, "Łowcy"). The clip is fetched only when it opens. */
export default function LowcySlice({ t, copy, copied }: { t: Messages["home"]["lowcy"]; copy: string; copied: string }) {
  const [open, setOpen] = useState(false);
  const [near, setNear] = useState(false);
  const [clip, setClip] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [zone, setZone] = useState(LAST);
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
    setOpen(false);
    setNear(false);
  };

  useEffect(() => () => clearTimeout(timer.current), []);

  // Plays from the start on every opening and stops on the last frame, the End.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (!open) {
      v.pause();
      return;
    }
    v.currentTime = 0;
    v.play().catch(() => {});
    let raf = requestAnimationFrame(function tick() {
      if (!v.paused) {
        let i = LAST;
        while (i > 0 && v.currentTime < LOWCY_ZONE_STARTS[i]) i--;
        setZone(i);
      }
      if (!v.ended) raf = requestAnimationFrame(tick);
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
    <section ref={root} className="lowcy" data-state={open ? "open" : near ? "near" : "rest"} aria-label={t.label} onBlur={onBlur}>
      <div className="lowcy-slide" onPointerMove={onMove} onPointerLeave={onLeave}>
        {/* The fox and its sign stand in front of the cut, so they stick out over its edge. */}
        <button ref={handle} type="button" className="lowcy-handle" aria-expanded={open} aria-controls="lowcy-more" aria-label={t.open} onClick={() => (open ? hide() : show())}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="lowcy-fox" src="/lowcy/lis.webp" alt="" width={480} height={476} />
          <span className="lowcy-words">
            <span className="lowcy-psst">{t.psst}</span>
            <span className="lowcy-tag">{t.tag}</span>
          </span>
          <ChevronDown className="lowcy-chevron" size={22} aria-hidden />
        </button>
        <div className="lowcy-panel" onClick={open ? undefined : show}>
          <span className="lowcy-edge" aria-hidden />
          <div className="lowcy-more" id="lowcy-more" inert={!open}>
            <div className="lowcy-inner">
              <div className="lowcy-show" aria-hidden>
                {clip && (
                  <video ref={video} className={playing ? "on" : undefined} muted playsInline preload="auto" onPlaying={() => setPlaying(true)}>
                    <source src="/lowcy/tunel.webm" type='video/webm; codecs="av01.0.04M.08"' />
                    <source src="/lowcy/tunel.mp4" type="video/mp4" />
                  </video>
                )}
                <p className="lowcy-zone">
                  <span style={{ color: `color-mix(in srgb, ${LOWCY_ZONE_COLORS[zone]} 70%, white)` }}>{t.zones[zone]}</span>
                  <span className="lowcy-steps">
                    {LOWCY_ZONE_COLORS.map((color, i) => (
                      <i key={color} className={i === zone ? "now" : undefined} style={i <= zone ? { background: color } : undefined} />
                    ))}
                  </span>
                </p>
              </div>
              <div className="lowcy-copy">
                <p className="lowcy-status">{t.status}</p>
                <h2 className="lowcy-logo">{t.title}</h2>
                <p className="lowcy-text">{t.text}</p>
                <ul className="lowcy-facts">
                  {t.facts.map((f) => <li key={f.text}><strong>{f.n}</strong> {f.text}</li>)}
                </ul>
                <div className="lowcy-address">
                  <span className="lowcy-address-label">{t.address}</span>
                  <span className="lowcy-address-row">
                    <code>{LOWCY_ADDRESS}</code>
                    <CopyButton text={LOWCY_ADDRESS} label={copy} copiedLabel={copied} />
                  </span>
                  <span className="lowcy-note">{t.note}</span>
                </div>
              </div>
              <button type="button" className="lowcy-close" aria-label={t.close} onClick={() => { handle.current?.focus({ preventScroll: true }); hide(); }}>
                <X size={20} aria-hidden />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
