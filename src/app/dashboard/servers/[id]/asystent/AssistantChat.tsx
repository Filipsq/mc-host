"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Mic, MicOff, SendHorizontal, Square, Trash2 } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import type { Brain } from "@/lib/assistant";
import { answerConsentAction, askAssistantAction, clearAssistantAction, startAiTaskAction, stopAssistantAction } from "./actions";

type Consent = { id: string; text: string; detail?: string };
type Line = { id: string; role: "user" | "assistant"; text: string; steps: string[]; usedPercent?: number | null };

type Props = {
  serverId: string;
  ready: boolean; // paid for with budget left
  locale: string;
  initial: Line[];
  /** It's still on an earlier request (the page was reloaded meanwhile). */
  working: boolean;
  /** "Utwórz z AI": the description the assistant builds the new server from, sent once on arrival. */
  task?: string;
  /** The modes of the server's level, cheapest first. */
  brains: readonly Brain[];
  names: Messages["assistant"]["brains"];
  left: Partial<Record<Brain, string>>; // what the remaining limit is enough for in each mode
  t: Messages["assistant"]["chat"];
};

// The browser's own speech recognition (Chrome, Edge, Android, Safari): free, nothing is sent to us but the text.
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ul className="assistant-steps muted small">
      {steps.map((s, i) => (
        <li key={i}>
          <Check size={14} aria-hidden /> <span>{s}</span>
        </li>
      ))}
    </ul>
  );
}

/** The chat with the assistant: type or say what to do; it answers with what it did. */
/** Where this browser keeps the mode picked last. */
const BRAIN_KEY = "assistant-brain";

export default function AssistantChat({ serverId, ready, locale, initial, working, task, brains, names, left, t }: Props) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>(initial);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Brain>();
  const brain = picked && brains.includes(picked) ? picked : brains[0]; // the cheapest, until another is picked
  useEffect(() => setPicked((localStorage.getItem(BRAIN_KEY) as Brain | null) ?? undefined), []);
  const pick = (b: Brain) => {
    setPicked(b);
    localStorage.setItem(BRAIN_KEY, b);
  };
  const [error, setError] = useState<string | null>(null);
  const [starting, startTransition] = useTransition();
  const [busy, setBusy] = useState(working);
  const [steps, setSteps] = useState<string[]>([]);
  const [stopping, setStopping] = useState(false);
  const [consent, setConsent] = useState<Consent>();
  const answered = useRef<string>(undefined); // sent, but the next look may still bring it
  const pending = starting || busy;
  const [listening, setListening] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const before = useRef(""); // what was typed before speaking
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCanSpeak(!!recognitionCtor());
    return () => recognition.current?.stop();
  }, []);
  // A server made with "Utwórz z AI": the assistant starts building it straight away, once.
  const taskSent = useRef(false);
  useEffect(() => {
    if (!task || !ready || taskSent.current) return;
    taskSent.current = true;
    send(task, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, [task, ready]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [lines.length, pending, steps.length, consent]);

  // The work goes on by itself on the server; this follows it, also after a reload.
  useEffect(() => {
    if (!busy) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const res = await fetch(`/api/servers/${serverId}/assistant`, { cache: "no-store" });
        if (res.ok) {
          const p = (await res.json()) as { working: boolean; steps?: string[]; consent?: Consent; reply?: { id: string; text: string; steps: string[]; usedPercent: number | null } };
          if (gone) return;
          if (!p.working) {
            const reply = p.reply;
            if (reply) setLines((l) => (l.some((x) => x.id === reply.id) ? l : [...l, { ...reply, role: "assistant" }]));
            else setError(t.errors.interrupted); // the site restarted meanwhile
            setBusy(false);
            setSteps([]);
            setConsent(undefined);
            setStopping(false);
            router.refresh(); // the budget bar and the server's state
            return;
          }
          setSteps(p.steps ?? []);
          setConsent((c) => (p.consent?.id === answered.current ? undefined : c?.id === p.consent?.id ? c : p.consent));
        }
      } catch {
        // Offline for a moment: ask again.
      }
      if (!gone) timer = setTimeout(look, 2000);
    };
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [busy, serverId, router, t.errors.interrupted]);

  const toggleMic = () => {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = locale === "pl" ? "pl-PL" : "en-US";
    r.interimResults = true;
    r.continuous = false;
    before.current = text ? `${text.trimEnd()} ` : "";
    r.onresult = (e) => {
      let said = "";
      for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
      setText(before.current + said);
    };
    r.onend = () => setListening(false);
    r.onerror = () => {
      setListening(false);
      setError(t.micFailed);
    };
    recognition.current = r;
    setError(null);
    setListening(true);
    r.start();
  };

  const send = (ask: string, fromTask = false) => {
    const trimmed = ask.trim();
    if (!trimmed || pending) return;
    recognition.current?.stop();
    setError(null);
    if (!fromTask) setText("");
    setLines((l) => [...l, { id: `local-${Date.now()}`, role: "user", text: trimmed, steps: [] }]);
    startTransition(async () => {
      const r = fromTask ? await startAiTaskAction(serverId) : await askAssistantAction(serverId, trimmed, brain);
      if ("error" in r) {
        setError(t.errors[r.error]);
        return;
      }
      setBusy(true);
    });
  };

  const answer = (yes: boolean) => {
    if (!consent) return;
    answered.current = consent.id;
    setConsent(undefined);
    void answerConsentAction(serverId, consent.id, yes);
  };

  const clear = () => {
    if (!confirm(t.clearConfirm)) return;
    startTransition(async () => {
      await clearAssistantAction(serverId);
      setLines([]);
    });
  };

  return (
    <section className="card stack assistant-chat">
      <div className="assistant-lines" aria-live="polite">
        {lines.length === 0 && (
          <div className="stack-tight">
            <p className="muted">{t.empty}</p>
            <div className="assistant-examples">
              {t.examples.map((ex) => (
                <button key={ex} type="button" className="secondary small" disabled={!ready || pending} onClick={() => send(ex)}>
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}
        {lines.map((l) => (
          <div key={l.id} className={`assistant-line ${l.role}`}>
            {l.steps.length > 0 && <Steps steps={l.steps} />}
            <p>{l.text}</p>
            {l.usedPercent != null && <p className="muted small assistant-used">{l.usedPercent < 1 ? t.usedLittle : format(t.used, { percent: Math.round(l.usedPercent) })}</p>}
          </div>
        ))}
        {pending && (
          <div className="assistant-line assistant">
            {steps.length > 0 && <Steps steps={steps} />}
            {consent && !stopping ? (
              <div className="assistant-consent" role="alert">
                <strong>{t.consent.title}</strong>
                <p>{consent.text}</p>
                {consent.detail && <code>{consent.detail}</code>}
                <div className="row-inline">
                  <button type="button" className="small" onClick={() => answer(true)}>
                    {t.consent.allow}
                  </button>
                  <button type="button" className="secondary small" onClick={() => answer(false)}>
                    {t.consent.deny}
                  </button>
                </div>
                <p className="muted small">{t.consent.wait}</p>
              </div>
            ) : (
              <p className="muted">{stopping ? t.stopping : t.working}</p>
            )}
            {busy && !stopping && (
              <button
                type="button"
                className="secondary small assistant-stop"
                onClick={() => {
                  setStopping(true);
                  void stopAssistantAction(serverId);
                }}
              >
                <Square size={14} aria-hidden /> {t.stop}
              </button>
            )}
          </div>
        )}
        <div ref={end} />
      </div>

      {brains.length > 1 && (
        <fieldset className="assistant-brains" disabled={!ready || pending}>
          <legend className="small">{t.mode}</legend>
          <div>
            {brains.map((b) => (
              <label key={b}>
                <input type="radio" name="brain" value={b} checked={b === brain} onChange={() => pick(b)} />
                <span>{names[b].name}</span>
              </label>
            ))}
          </div>
          <p className="muted small">{names[brain].hint}</p>
        </fieldset>
      )}
      {ready && <p className="muted small">{left[brain]}</p>}
      <form
        className="assistant-form"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(text);
            }
          }}
          placeholder={listening ? t.listening : t.placeholder}
          maxLength={1000}
          rows={2}
          disabled={!ready}
          aria-label={t.placeholder}
        />
        {canSpeak && (
          <button type="button" className={listening ? "danger" : "secondary"} onClick={toggleMic} disabled={!ready || pending} aria-label={listening ? t.micStop : t.mic} title={listening ? t.micStop : t.mic}>
            {listening ? <MicOff size={18} aria-hidden /> : <Mic size={18} aria-hidden />}
          </button>
        )}
        <button type="submit" disabled={!ready || pending || !text.trim()} aria-label={t.send} title={t.send}>
          <SendHorizontal size={18} aria-hidden />
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {lines.length > 0 && (
        <button type="button" className="link small muted" onClick={clear} disabled={pending}>
          <Trash2 size={14} aria-hidden /> {t.clear}
        </button>
      )}
    </section>
  );
}
