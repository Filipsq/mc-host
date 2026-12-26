"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Minus, Plus } from "lucide-react";
import { toast } from "@/components/toast";
import { mayLeave } from "@/components/useUnsaved";
import type { Messages } from "@/i18n/messages";
import { quickSettingAction, type QuickChange } from "../actions";
import { useServerJob } from "./JobProvider";

type Texts = { quick: Messages["quick"]; errors: Messages["settings"]["errors"] };

/** Saves one setting from where it is shown: a server that is off has it at once, a running one restarts with it. */
function useQuickSave(id: string, running: boolean, t: Texts, close: () => void) {
  const router = useRouter();
  const { watch } = useServerJob();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (change: QuickChange) => {
    // The restart ends with a fresh page, so unsaved edits on this one are asked about first.
    if (running && !mayLeave()) return;
    start(async () => {
      const result = await quickSettingAction(id, change, !running).catch(() => null);
      if (!result) return setError(t.quick.failed);
      if (result.error) return setError(t.errors[result.error]);
      close();
      if (running) return watch();
      toast(t.quick.saved);
      router.refresh();
    });
  };
  return { save, pending, error };
}

/** The last part of a quick change: what the restart means for players, and the button that saves. */
function SaveRow({ running, pending, disabled, onSave, t }: { running: boolean; pending: boolean; disabled?: boolean; onSave: () => void; t: Messages["quick"] }) {
  return (
    <div className="quick-pop-save">
      {running && <p className="small muted">{t.restartNote}</p>}
      <button type="button" disabled={pending || disabled} onClick={onSave}>
        {pending && <Loader2 size={16} className="spin" aria-hidden />} {pending ? t.saving : running ? t.saveRestart : t.save}
      </button>
    </div>
  );
}

export type Choice<V> = { value: V; label: string; hint?: string; /** What to know before saving it. */ warning?: string };

/**
 * One of a few values. On a server that is off a click saves it straight away;
 * a restart, or a value with a warning, gets a button to confirm it first.
 */
export function ChoiceEdit<V extends string | boolean>({ id, value, choices, change, running, note, close, t }: {
  id: string;
  value: V;
  choices: Choice<V>[];
  change: (value: V) => QuickChange;
  running: boolean;
  note?: string;
  close: () => void;
  t: Texts;
}) {
  const { save, pending, error } = useQuickSave(id, running, t, close);
  const [picked, setPicked] = useState(value);
  const warning = picked !== value ? choices.find((c) => c.value === picked)?.warning : undefined;
  const confirm = picked !== value && (running || !!warning);
  return (
    <>
      <div className="quick-pop-list">
        {choices.map((c) => (
          <button
            key={String(c.value)}
            type="button"
            className="quick-pop-row"
            aria-pressed={c.value === picked}
            disabled={pending}
            onClick={() => {
              setPicked(c.value);
              if (c.value !== value && !running && !c.warning) save(change(c.value));
            }}
          >
            <span>
              {c.label}
              {c.hint && <small>{c.hint}</small>}
            </span>
            {c.value === picked && (pending && !confirm ? <Loader2 size={17} className="spin" aria-hidden /> : <Check size={17} aria-hidden />)}
          </button>
        ))}
      </div>
      {note && !confirm && <p className="quick-pop-note small muted">{note}</p>}
      {warning && <p className="quick-pop-note notice warn small">{warning}</p>}
      {error && <p className="quick-pop-note error small">{error}</p>}
      {confirm && <SaveRow running={running} pending={pending} onSave={() => save(change(picked))} t={t.quick} />}
    </>
  );
}

/** The number of players at once, up to what the plan allows. */
export function LimitEdit({ id, value, max, running, close, t }: { id: string; value: number; max: number; running: boolean; close: () => void; t: Texts }) {
  const { save, pending, error } = useQuickSave(id, running, t, close);
  const [text, setText] = useState(String(value));
  const n = Number(text);
  const valid = Number.isInteger(n) && n >= 1 && n <= max;
  const step = (by: number) => setText(String(Math.min(max, Math.max(1, (Number.isFinite(n) ? n : value) + by))));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && n !== value) save({ maxPlayers: n });
      }}
    >
      <div className="quick-pop-number">
        <button type="button" className="secondary" onClick={() => step(-1)} disabled={pending || n <= 1} aria-label={t.quick.less}>
          <Minus size={17} aria-hidden />
        </button>
        <input type="number" inputMode="numeric" min={1} max={max} value={text} onChange={(e) => setText(e.target.value)} disabled={pending} aria-label={t.quick.labels.maxPlayers} />
        <button type="button" className="secondary" onClick={() => step(1)} disabled={pending || n >= max} aria-label={t.quick.more}>
          <Plus size={17} aria-hidden />
        </button>
      </div>
      <p className="quick-pop-note small muted">{t.quick.limitMax.replace("{n}", String(max))}</p>
      {error && <p className="quick-pop-note error small">{error}</p>}
      {n !== value && <SaveRow running={running} pending={pending} disabled={!valid} onSave={() => valid && save({ maxPlayers: n })} t={t.quick} />}
    </form>
  );
}

/** Scrolls the row that is on now into view when a long list opens. */
export function useShowCurrent<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const row = ref.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (row && ref.current) ref.current.scrollTop = row.offsetTop - ref.current.clientHeight / 2 + row.offsetHeight / 2;
  }, []);
  return ref;
}
