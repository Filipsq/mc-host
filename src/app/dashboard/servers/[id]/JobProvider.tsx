"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Archive, Check, Loader2, TriangleAlert, Zap } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import type { JobView } from "@/lib/serverJob";

type Question = { title: string; text: string; submit: string };

type ServerJob = {
  /** Asks before a long change, and whether to back up first: null when the owner backs out. */
  ask: (question: Question) => Promise<{ backup: boolean } | null>;
  /** Shows the window of the change an action has just started. */
  watch: () => void;
  /** The change running now, also while its window is hidden. */
  job: JobView | null;
};

const Context = createContext<ServerJob | null>(null);

/** The panel's window for long changes to the server (src/lib/serverJob.ts). */
export function useServerJob() {
  const value = useContext(Context);
  if (!value) throw new Error("useServerJob outside the server's panel");
  return value;
}

const POLL_MS = 2_000;

type Phase = "idle" | "running" | "done" | "error";
type Offer = { backup: boolean; minutes?: number; replaces?: boolean };

/**
 * Around every page of a server's panel: the question before a long change
 * ("with a backup, about 7 minutes" or "without, faster") and the window with
 * its steps and percentage. That window covers the panel, so nobody clicks
 * Start in the middle; it comes back after a reload, and the change goes on
 * even with the page closed.
 */
export default function JobProvider({ id, initial, t, children }: { id: string; initial: "window" | "hidden" | null; t: Messages["serverJob"]; children: ReactNode }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>(initial ? "running" : "idle");
  const [hidden, setHidden] = useState(initial === "hidden");
  const [job, setJob] = useState<JobView | null>(null);

  const watch = useCallback(() => {
    setJob(null);
    setHidden(false);
    setPhase("running");
  }, []);

  useEffect(() => {
    if (phase !== "running") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function look() {
      const res = await fetch(`/api/servers/${id}/job`, { cache: "no-store" }).catch(() => null);
      if (stopped) return;
      // No answer (e.g. the site restarts for a moment): keep asking.
      const body = res?.ok ? ((await res.json().catch(() => null)) as { job: JobView | null } | null) : null;
      if (stopped) return;
      if (body) {
        const now = body.job;
        if (!now || (now.ended && now.error)) {
          // Gone without an end: the site restarted while it ran.
          setJob(now);
          setHidden(false);
          return setPhase("error");
        }
        // Never backwards: the first guesses may run ahead of the backup's real size.
        setJob((was) => (was && was.kind === now.kind && was.percent > now.percent ? { ...now, percent: was.percent } : now));
        if (now.ended) {
          // A full load, so every part of the panel shows the server as it is now.
          if (now.url) return window.location.assign(now.url);
          return setPhase("done");
        }
      }
      timer = setTimeout(look, POLL_MS);
    }
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [phase, id]);

  // Finished while hidden: the page just shows the result.
  useEffect(() => {
    if (phase !== "done" || !hidden) return;
    setPhase("idle");
    router.refresh();
  }, [phase, hidden, router]);

  const [question, setQuestion] = useState<(Question & { answer: (a: { backup: boolean } | null) => void }) | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const ask = useCallback(
    (q: Question) =>
      new Promise<{ backup: boolean } | null>((resolve) => {
        setOffer(null);
        setQuestion({ ...q, answer: resolve });
        fetch(`/api/servers/${id}/job?ask`, { cache: "no-store" })
          .then((res) => (res.ok ? (res.json() as Promise<Offer>) : null))
          .catch(() => null)
          // Couldn't tell: offered without the time; the server skips it where the plan has none.
          .then((got) => setOffer(got ?? { backup: true }));
      }),
    [id],
  );
  const answer = (a: { backup: boolean } | null) => {
    question?.answer(a);
    setQuestion(null);
  };

  const close = () => {
    setPhase("idle");
    router.refresh();
  };

  return (
    <Context.Provider value={{ ask, watch, job: phase === "running" ? job : null }}>
      {children}
      {question && <AskDialog question={question} offer={offer} onAnswer={answer} t={t} />}
      {phase !== "idle" && !hidden && <ProgressDialog phase={phase} job={job} onHide={() => setHidden(true)} onClose={close} t={t} />}
    </Context.Provider>
  );
}

/** Opens the dialog over everything as soon as it's on the page. */
function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) {
      d.showModal();
      d.focus();
    }
  }, []);
  return dialog;
}

function AskDialog({ question, offer, onAnswer, t }: { question: Question; offer: Offer | null; onAnswer: (a: { backup: boolean } | null) => void; t: Messages["serverJob"] }) {
  const dialog = useModal();
  const [backup, setBackup] = useState(true);
  const time = offer?.minutes ? format(t.ask.about, { n: offer.minutes }) : t.ask.fewMinutes;
  return (
    <dialog
      ref={dialog}
      className="queue-dialog job-dialog"
      tabIndex={-1}
      aria-labelledby="job-ask-title"
      onCancel={(e) => {
        e.preventDefault();
        onAnswer(null);
      }}
    >
      <h3 id="job-ask-title">{question.title}</h3>
      <p className="queue-text">{question.text}</p>
      {!offer ? (
        <p className="muted small job-counting" role="status">
          <Loader2 size={14} className="spin" aria-hidden /> {t.ask.counting}
        </p>
      ) : offer.backup ? (
        <fieldset className="job-choices">
          <legend>{t.ask.legend}</legend>
          <label className="choice plan-choice">
            <input type="radio" name="job-backup" checked={backup} onChange={() => setBackup(true)} />
            <span className="stack-tight">
              <span className="job-choice-head">
                <Archive size={16} aria-hidden /> <strong>{t.ask.with}</strong> <span className="chip small-chip">{time}</span>
              </span>
              <span className="muted small">{offer.replaces ? `${t.ask.withText} ${t.ask.replaces}` : t.ask.withText}</span>
            </span>
          </label>
          <label className="choice plan-choice">
            <input type="radio" name="job-backup" checked={!backup} onChange={() => setBackup(false)} />
            <span className="stack-tight">
              <span className="job-choice-head">
                <Zap size={16} aria-hidden /> <strong>{t.ask.without}</strong> <span className="chip small-chip">{t.ask.fast}</span>
              </span>
              <span className="muted small">{t.ask.withoutText}</span>
            </span>
          </label>
        </fieldset>
      ) : (
        <p className="muted small">{t.ask.noBackups}</p>
      )}
      <div className="queue-actions">
        <button type="button" disabled={!offer} onClick={() => onAnswer({ backup: !!offer?.backup && backup })}>
          {question.submit}
        </button>
        <button type="button" className="secondary" onClick={() => onAnswer(null)}>
          {t.ask.cancel}
        </button>
      </div>
    </dialog>
  );
}

function ProgressDialog({ phase, job, onHide, onClose, t }: { phase: Exclude<Phase, "idle">; job: JobView | null; onHide: () => void; onClose: () => void; t: Messages["serverJob"] }) {
  const dialog = useModal();
  const percent = phase === "done" ? 100 : (job?.percent ?? 0);
  const canClose = phase !== "running";
  const title = phase === "error" ? t.errorTitle : phase === "done" ? t.doneTitle : job ? t.titles[job.kind] : t.starting;
  return (
    <dialog
      ref={dialog}
      className="queue-dialog job-dialog"
      tabIndex={-1}
      aria-labelledby="job-title"
      // Esc doesn't get past it while the server changes.
      onCancel={(e) => {
        e.preventDefault();
        if (canClose) onClose();
        else if (job?.background) onHide();
      }}
    >
      <h3 id="job-title" className="job-title">
        {phase === "error" && <TriangleAlert size={20} aria-hidden />}
        {phase === "done" && <Check size={20} aria-hidden />}
        {title}
      </h3>
      {phase === "error" ? (
        <p className="queue-text">{t.errors[job?.error ?? "lost"]}</p>
      ) : (
        <>
          <div className="job-percent">
            <strong>{percent}%</strong>
            {phase === "running" && job?.minutesLeft !== undefined && (
              <span className="muted small">{job.minutesLeft > 1 ? format(t.left, { n: job.minutesLeft }) : t.leftLast}</span>
            )}
          </div>
          <div className="job-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-labelledby="job-title">
            <span style={{ transform: `scaleX(${percent / 100})` }} />
          </div>
          {job && (
            <div className="start-steps">
              <ol>
                {job.steps.map((s, i) => {
                  const done = phase === "done" || i < job.step;
                  const now = !done && i === job.step;
                  return (
                    <li key={s} className={done ? "done" : now ? "now" : undefined}>
                      <span className="start-step-mark" aria-hidden>
                        {done ? <Check size={14} /> : now ? <Loader2 size={14} className="spin" /> : null}
                      </span>
                      {t.steps[s]}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
          {phase === "running" && <p className="muted small job-note">{job?.background ? t.noteBackground : t.note}</p>}
        </>
      )}
      {(canClose || job?.background) && (
        <div className="queue-actions">
          <button type="button" className={canClose ? undefined : "secondary"} onClick={canClose ? onClose : onHide}>
            {canClose ? t.ok : t.hide}
          </button>
        </div>
      )}
    </dialog>
  );
}
