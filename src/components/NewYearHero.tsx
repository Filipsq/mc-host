"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { ArrowRight, Copy, X } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import { NEW_YEAR, NEW_YEAR_END } from "@/lib/seasonal";
import { copyText } from "@/lib/copyText";
import HeroStage, { HeroGround } from "./HeroStage";
import "./newYear.css";

const code = NEW_YEAR.code.toUpperCase();
const vars = { percent: NEW_YEAR.discount };
const goal = 5;

type Props = { t: Messages["newYear"]; signedIn: boolean; intro: ReactNode; art: ReactNode };

// Clicks only change the state of this page. The wish never leaves the browser.
export default function NewYearHero({ t, signedIn, intro, art }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "play" | "wish" | "won">("idle");
  const [score, setScore] = useState(0);
  const [wish, setWish] = useState("");
  const [copied, setCopied] = useState(false);
  const [burst, setBurst] = useState({ x: 0, y: 0 });
  const [lastHit, setLastHit] = useState<number | null>(null);
  const campaign = useRef<HTMLDivElement>(null);
  const play = useRef<HTMLButtonElement>(null);
  const playing = step !== "idle";
  const finale = step === "wish" || step === "won";

  useEffect(() => {
    const timer = setTimeout(() => router.refresh(), Math.max(0, NEW_YEAR_END - Date.now()) + 500);
    return () => clearTimeout(timer);
  }, [router]);

  useEffect(() => {
    if (lastHit === null) return;
    const timer = setTimeout(() => setLastHit(null), 420);
    return () => clearTimeout(timer);
  }, [lastHit]);

  useEffect(() => {
    if (!playing) return;
    const node = campaign.current;
    node?.querySelector<HTMLElement>("[data-step]")?.focus({ preventScroll: true });
    if (matchMedia("(max-width: 960px)").matches) node?.scrollIntoView({ block: "start" });
  }, [step, playing]);

  function start(points: number) {
    setWish("");
    setCopied(false);
    setScore(points);
    setLastHit(null);
    setBurst({ x: 0, y: 0 });
    setStep("play");
  }

  function close() {
    setStep("idle");
    requestAnimationFrame(() => play.current?.focus({ preventScroll: true }));
  }

  function hit(event: MouseEvent<HTMLButtonElement>, n: number) {
    if (lastHit === n) return;
    setLastHit(n);
    const { offsetLeft: x, offsetTop: y } = event.currentTarget;
    setBurst({ x, y });
    setScore(score + 1);
    if (score + 1 === goal) setStep("wish");
  }

  function finish() {
    if (!wish.trim()) return;
    if (Date.now() >= NEW_YEAR_END) return router.refresh();
    try { localStorage.setItem(NEW_YEAR.storage, code); } catch { /* The code can also be entered manually. */ }
    setStep("won");
  }

  return (
    <section className={"hero ny-hero" + (playing ? " ny-playing" : "")}
      onKeyDown={(e) => { if (playing && e.key === "Escape") close(); }}>
      <div className="ny-sky" aria-hidden>
        <i /><i /><i /><i /><i />
        {playing && <><i /><i /></>}
        {finale && <><i /><i /><i /></>}
      </div>
      <div className="container hero-grid">
        <div className="hero-copy">
          {intro}
          <div className="ny-campaign" ref={campaign}>
            {!playing ? (
              <button className="ny-promo" ref={play} onClick={() => start(0)}>
                <span className="ny-fly" aria-hidden />
                <span><strong>{t.play} <em>{format(t.reward, vars)}</em></strong><small>{t.when}</small></span>
                <i><ArrowRight size={22} aria-hidden /></i>
              </button>
            ) : (
              <>
                <div className="ny-card">
                  <button className="ny-exit" onClick={close} aria-label={t.close}><X size={17} aria-hidden /></button>
                  {step === "play" ? (
                    <>
                      <span className="ny-step">{format(t.step, { n: 1 })}</span>
                      <h2 tabIndex={-1} data-step>{t.title}</h2>
                      <p>{t.instructions}</p>
                      <div className="ny-score" role="status">
                        {Array.from({ length: goal }, (_, i) => <i key={i} className={i < score ? "lit" : ""} />)}
                        <b>{score} / {goal}</b>
                      </div>
                    </>
                  ) : step === "wish" ? (
                    <form onSubmit={(e) => { e.preventDefault(); finish(); }}>
                      <span className="ny-step">✓ {t.done} · {format(t.step, { n: 2 })}</span>
                      <h2 tabIndex={-1} data-step><label htmlFor="ny-wish">{t.question}</label></h2>
                      <div className="ny-options">
                        {t.options.map((option) => (
                          <button key={option} type="button" onClick={() => setWish(option)} aria-pressed={option === wish}>{option}</button>
                        ))}
                      </div>
                      <input id="ny-wish" maxLength={100} required autoComplete="off" placeholder={t.placeholder} value={wish}
                        onChange={(e) => setWish(e.target.value)} aria-describedby="ny-hint" />
                      <div className="ny-row">
                        <small id="ny-hint">{t.local}</small>
                        <button className="ny-gold" disabled={!wish.trim()}>{t.send} <ArrowRight size={18} aria-hidden /></button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <span className="ny-step">{t.received} ♥</span>
                      <h2 tabIndex={-1} data-step>{format(t.won, vars)}</h2>
                      <div className="ny-row">
                        <button className="ny-gold" title={t.copy} onClick={async () => setCopied(await copyText(code))}>
                          {code} <Copy size={16} aria-hidden />
                        </button>
                        <Link className="button" href={signedIn ? "/dashboard/new?kod=" + code : "/signup"}>{signedIn ? t.use : t.signup}</Link>
                      </div>
                      <div className="ny-row">
                        <button className="ny-again" onClick={() => start(0)}>{t.again}</button>
                        <small role="status">{copied && t.copied}</small>
                      </div>
                    </>
                  )}
                </div>
                <p className="ny-terms">{t.terms}</p>
              </>
            )}
          </div>
        </div>
        <HeroStage>
          {!playing && <button className="ny-starter" aria-label={t.start} onClick={() => start(1)} />}
          <div className="ny-thanks">{t.thanks} <i aria-hidden /></div>
          <div className="ny-year">2027</div>
          {art}
          {step === "play" && (
            <div className="ny-field">
              {[1, 2, 3].map(n => (
                <button key={n} className="ny-rocket" aria-label={format(t.fire, { n })} aria-disabled={n === lastHit}
                  onClick={(event) => hit(event, n)}><i aria-hidden /></button>
              ))}
              {score > 0 && burst.x > 0 && <span key={score} className="ny-hit" style={{ left: burst.x, top: burst.y }} aria-hidden />}
            </div>
          )}
          {finale && (
            <div className={"ny-heart" + (step === "won" ? " ny-sent" : "")} aria-hidden>
              <i /><span className={wish.length > 50 ? "ny-long" : ""}>{wish.trim()}</span>
            </div>
          )}
        </HeroStage>
      </div>
      {playing && <div className="ny-village" aria-hidden />}
      <HeroGround />
    </section>
  );
}
