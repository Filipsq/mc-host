"use client";

import { useRef, useState } from "react";
import { Check, Sparkles, X } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";

type Props = {
  t: Messages["ai"];
  /** Signed out, the description goes through sign-up first. */
  action: string;
  price: string; // the assistant's price, formatted
  days: number;
  maxLength: number;
};

/**
 * "Utwórz z AI" on the home page: a button that opens what the paid AI assistant
 * does and costs, with the description field. The pick is shown before paying
 * (dashboard/new?ai=1&opis=…).
 */
export default function AiHeroDialog({ t, action, price, days, maxLength }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");

  return (
    <>
      <button type="button" className="button large secondary ai-hero-open" onClick={() => dialog.current?.showModal()}>
        <Sparkles size={18} aria-hidden /> {t.heroButton}
      </button>
      <dialog
        ref={dialog}
        className="ai-dialog"
        aria-labelledby="ai-dialog-title"
        // A click on the dimmed backdrop (the dialog element itself) closes it.
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <form className="stack" action={action} method="get">
          <input type="hidden" name="ai" value="1" />
          <header className="ai-dialog-head">
            <h2 id="ai-dialog-title">
              <Sparkles size={20} aria-hidden /> {t.dialogTitle}
            </h2>
            <button type="button" className="secondary small" aria-label={t.close} onClick={() => dialog.current?.close()}>
              <X size={20} aria-hidden />
            </button>
          </header>
          <p className="muted">{t.dialogIntro}</p>
          <ul className="ai-dialog-can">
            {t.dialogCan.map((line) => (
              <li key={line}>
                <Check size={16} aria-hidden /> {line}
              </li>
            ))}
          </ul>
          <textarea
            name="opis"
            required
            rows={3}
            maxLength={maxLength}
            value={text}
            placeholder={t.placeholder}
            aria-label={t.formTitle}
            onChange={(e) => setText(e.target.value)}
          />
          {!text && (
            <div className="chat-suggestions ai-examples">
              {t.examples.map((ex) => (
                <button key={ex} type="button" className="chip" onClick={() => setText(ex)}>
                  {ex}
                </button>
              ))}
            </div>
          )}
          <dl className="ai-dialog-price">
            <div>
              <dt>{t.dialogPricePlan}</dt>
              <dd>{t.dialogPricePlanValue}</dd>
            </div>
            <div>
              <dt>{t.dialogPrice}</dt>
              <dd>{format(t.dialogPriceDays, { price, days })}</dd>
            </div>
          </dl>
          <div className="row ai-dialog-foot">
            <p className="muted small">{t.dialogNote}</p>
            <button type="submit">{t.dialogNext}</button>
          </div>
          <p className="muted small">{t.privacy}</p>
        </form>
      </dialog>
    </>
  );
}
