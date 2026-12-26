"use client";

import { useActionState, useEffect, useState } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import { RESET_KINDS, type ResetKind } from "@/lib/serverReset";
import { resetServerAction } from "./reset/actions";
import NoticeDialog from "./NoticeDialog";
import { useServerJob } from "./JobProvider";

type Props = {
  id: string;
  current: { kind: string; version: string };
  /** Versions offered for each kind, newest first ("LATEST" for the newest). */
  versions: Record<ResetKind, string[]>;
  /** Whether the plan makes a backup before the reset. */
  backup: boolean;
  /** A small button, for a card's title row. */
  small?: boolean;
  t: Messages["serverReset"];
};

/**
 * "Resetuj serwer" on the overview, beside the settings: a window to pick Paper or a mod
 * loader and a version, then a second step that says what goes and asks the
 * owner to tick that they understand before the red button works.
 */
export default function ResetServer({ id, current, versions, backup, small, t }: Props) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"pick" | "confirm">("pick");
  const startKind = (RESET_KINDS as readonly string[]).includes(current.kind) ? (current.kind as ResetKind) : "vanilla";
  const [kind, setKind] = useState<ResetKind>(startKind);
  const [version, setVersion] = useState(versions[startKind].includes(current.version) ? current.version : versions[startKind][0]);
  const [keepWorlds, setKeepWorlds] = useState(false);
  const [sure, setSure] = useState(false);
  const [state, action, pending] = useActionState(resetServerAction.bind(null, id), {});
  const { watch } = useServerJob();
  useEffect(() => {
    if (!state.started) return;
    setOpen(false);
    watch();
  }, [state, watch]);

  const pickKind = (k: ResetKind) => {
    setKind(k);
    if (!versions[k].includes(version)) setVersion(versions[k][0]);
  };
  const versionName = (v: string) => (v === "LATEST" ? t.latest : v);
  const close = () => {
    if (pending) return;
    setOpen(false);
    setStep("pick");
    setSure(false);
  };

  return (
    <>
      <button type="button" className={small ? "secondary small" : "secondary"} onClick={() => setOpen(true)}>
        {t.button}
      </button>
      <NoticeDialog
        open={open}
        onClose={close}
        tone={step === "pick" ? "warn" : "error"}
        badge={
          step === "pick" ? (
            <>
              <RotateCcw size={15} aria-hidden /> {t.badge}
            </>
          ) : (
            <>
              <TriangleAlert size={15} aria-hidden /> {t.confirmBadge}
            </>
          )
        }
        title={step === "pick" ? t.title : t.confirmTitle}
        closeLabel={t.close}
        actions={
          step === "pick" ? (
            <button type="button" onClick={() => setStep("confirm")}>
              {t.next}
            </button>
          ) : (
            <>
              <button type="submit" form="reset-server-form" className="danger-solid" disabled={!sure || pending}>
                {pending ? t.submitting : t.submit}
              </button>
              <button type="button" className="secondary" onClick={() => setStep("pick")} disabled={pending}>
                {t.back}
              </button>
            </>
          )
        }
      >
        <form id="reset-server-form" action={action} className="stack reset-form">
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="version" value={version} />
          {step === "pick" ? (
            <>
              <p className="queue-text">{t.intro}</p>
              <div className="reset-kinds" role="radiogroup" aria-label={t.title}>
                {RESET_KINDS.map((k) => (
                  <label key={k} className="choice plan-choice">
                    <input type="radio" name="kindPick" checked={kind === k} onChange={() => pickKind(k)} />
                    <span className="stack-tight">
                      <span>
                        <strong>{t.kinds[k]}</strong> {k === current.kind && <span className="chip small-chip">{t.current}</span>}
                      </span>
                      <span className="muted small">{t.hints[k]}</span>
                    </span>
                  </label>
                ))}
              </div>
              <label className="stack-tight">
                <span>{t.version}</span>
                <select value={version} onChange={(e) => setVersion(e.target.value)}>
                  {versions[kind].map((v) => (
                    <option key={v} value={v}>
                      {versionName(v)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <>
              <p className="queue-text">{format(t.willDelete, { type: t.kinds[kind], version: versionName(version) })}</p>
              <label className="choice">
                <input type="checkbox" name="keepWorlds" checked={keepWorlds} onChange={(e) => setKeepWorlds(e.target.checked)} disabled={pending} />
                <span>{t.keepWorlds}</span>
              </label>
              {!keepWorlds && <p className="notice warn">{t.worldsGo}</p>}
              <p className={backup ? "muted small" : "notice warn"}>{backup ? t.backup : t.noBackup}</p>
              <p className="muted small">{t.kept}</p>
              <label className="choice">
                <input type="checkbox" name="sure" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={pending} />
                <span>
                  <strong>{t.sure}</strong>
                </span>
              </label>
              {state.error && !pending && <p className="error">{t.errors[state.error]}</p>}
            </>
          )}
        </form>
      </NoticeDialog>
    </>
  );
}
