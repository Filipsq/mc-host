"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Mic, MicOff, SendHorizontal, Trash2 } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import { askAssistantAction, clearAssistantAction, startAiTaskAction } from "./actions";

type Line = { id: string; role: "user" | "assistant"; text: string; steps: string[] };

type Props = {
  serverId: string;
  ready: boolean; // paid for with budget left
  locale: string;
  initial: Line[];
  /** "Utwórz z AI": the description the assistant builds the new server from, sent once on arrival. */
  task?: string;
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

/** The chat with the assistant: type or say what to do; it answers with what it did. */
export default function AssistantChat({ serverId, ready, locale, initial, task, t }: Props) {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>(initial);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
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
  }, [lines.length, pending]);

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
      const r = fromTask ? await startAiTaskAction(serverId) : await askAssistantAction(serverId, trimmed);
      if ("error" in r) {
        setError(t.errors[r.error]);
        return;
      }
      setLines((l) => [...l, { id: `local-${Date.now()}-a`, role: "assistant", text: r.text, steps: r.steps }]);
      router.refresh(); // the budget bar
    });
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
            {l.steps.length > 0 && (
              <ul className="assistant-steps muted small">
                {l.steps.map((s, i) => (
                  <li key={i}>
                    <Check size={14} aria-hidden /> {s}
                  </li>
                ))}
              </ul>
            )}
            <p>{l.text}</p>
          </div>
        ))}
        {pending && <p className="assistant-line assistant muted">{t.working}</p>}
        <div ref={end} />
      </div>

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
