"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import { renameInPlaceAction } from "../actions";

/** The server's name at the top of the panel, with a pencil that turns it into a field for the owner. */
export default function HeadName({ id, name, editable, t }: { id: string; name: string; editable: boolean; t: { button: string; name: string; save: string; cancel: string; failed: string; errors: Messages["settings"]["rename"]["errors"] } }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const stop = () => {
    setEditing(false);
    setError(null);
  };

  if (!editing) {
    return (
      <h1 className="head-name">
        <span>{name}</span>
        {editable && (
          <button type="button" className="head-rename" onClick={() => setEditing(true)} title={t.button} aria-label={t.button}>
            <Pencil size={17} aria-hidden />
          </button>
        )}
      </h1>
    );
  }
  return (
    <>
      <h1 className="visually-hidden">{name}</h1>
      <form
        className="head-name-form"
        onKeyDown={(e) => e.key === "Escape" && stop()}
        onSubmit={(e) => {
          e.preventDefault();
          const next = String(new FormData(e.currentTarget).get("name")).trim();
          if (next === name) return stop();
          start(async () => {
            const result = await renameInPlaceAction(id, next).catch(() => null);
            if (!result) setError(t.failed);
            else if (result.error) setError(t.errors[result.error]);
            else stop();
          });
        }}
      >
        <input name="name" defaultValue={name} required minLength={3} maxLength={32} autoFocus onFocus={(e) => e.currentTarget.select()} aria-label={t.name} autoComplete="off" spellCheck={false} />
        <button type="submit" disabled={pending} title={t.save} aria-label={t.save}>
          {pending ? <Loader2 size={18} className="spin" aria-hidden /> : <Check size={18} aria-hidden />}
        </button>
        <button type="button" className="secondary" disabled={pending} onClick={stop} title={t.cancel} aria-label={t.cancel}>
          <X size={18} aria-hidden />
        </button>
        {error && <p className="error small">{error}</p>}
      </form>
    </>
  );
}
