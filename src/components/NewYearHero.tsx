"use client";

import { sendWish } from "@/app/sendWish";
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

export default function NewYearHero({ t, signedIn, intro, art }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "play" | "wish" | "won">("idle");
  const [score, setScore] = useState(0);
  const [wish, setWish] = useState("");
  const [nick, setNick] = useState("");
  const [stream, setStream] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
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
    setNick("");
    setStream(false);
    setError("");
    setSent(false);
    setCopied(false);
    setScore(points);
    setLastHit(null);
    setBurst({ x: 0, y: 0 });
    setStep("play");
  }

  function close() {
    if (!pending) setStep("idle");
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

  async function finish(submit: boolean) {
    if (pending || (submit && !wish.trim())) return;
    if (submit) {
      setPending(true);
      setError("");
      try {
        const result = await sendWish(wish, nick, stream);
        if (result === "closed") return router.refresh();
        if (result !== "ok") return setError(t[result]);
        setSent(true);
      } catch {
        return setError(t.fail);
      } finally {
        setPending(false);
      }
    }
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
                  <button className="ny-exit" disabled={pending} onClick={close} aria-label={t.close}><X size={17} aria-hidden /></button>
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
                    <form onSubmit={(e) => { e.preventDefault(); void finish(true); }}>
                      <span className="ny-step">✓ {t.done} · {format(t.step, { n: 2 })}</span>
                      <h2 tabIndex={-1} data-step><label htmlFor="ny-wish">{t.question}</label></h2>
                      <div className="ny-options">
                        {t.options.map((option) => (
                          <button disabled={pending} key={option} type="button" onClick={() => setWish(option)} aria-pressed={option === wish}>{option}</button>
                        ))}
                      </div>
                      <input disabled={pending} id="ny-wish" maxLength={100} required autoComplete="off" placeholder={t.placeholder} value={wish}
                        onChange={(e) => setWish(e.target.value)} aria-describedby="ny-hint" />
                      <input maxLength={16} disabled={pending} autoComplete="off" aria-label={t.nick}
                        placeholder={t.nick} value={nick} onChange={e => setNick(e.target.value)} />
                      <small className="ny-note" id="ny-hint">{t.local}</small>
                      <label className="ny-consent">
                        <input type="checkbox" disabled={pending} checked={stream} onChange={e => setStream(e.target.checked)} />
                        {t.stream}
                      </label>
                      {error && <p role="alert">{error}</p>}
                      <div className="ny-row">
                        <button className="ny-gold" disabled={pending || !wish.trim()}>{pending ? t.wait : t.send} <ArrowRight size={18} aria-hidden /></button>
                        <button className="ny-again" type="button" disabled={pending} onClick={() => void finish(false)}>{t.skip}</button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <span className="ny-step">{sent ? t.received : t.skipped} ♥</span>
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
