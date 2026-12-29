"use client";

import { useState } from "react";
import { Trash2, TriangleAlert } from "lucide-react";
import { deleteServerAction } from "../actions";
import type { Messages } from "@/i18n/messages";
import NoticeDialog from "./NoticeDialog";

type Props = {
  id: string;
  name: string;
  /** What goes and whether it can be taken back, ready-made for this server (settings/page.tsx). */
  text: string;
  /** The paid days that would be lost; none on a free server. */
  paid?: string;
  /** Where the world and files can be saved first. */
  filesHref?: string;
  t: Messages["server"]["deleting"];
};

/** "Usuń serwer": a window that says what's lost and works only once the server's name is typed. */
export default function DeleteServer({ id, name, text, paid, filesHref, t }: Props) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const matches = typed.trim().toLowerCase() === name.trim().toLowerCase();
  const close = () => {
    if (pending) return;
    setOpen(false);
    setTyped("");
    setFailed(false);
  };
  return (
    <>
      <button type="button" className="danger" onClick={() => setOpen(true)}>
        <Trash2 size={16} aria-hidden /> {t.button}
      </button>
      <NoticeDialog
        open={open}
        onClose={close}
        tone="error"
        badge={
          <>
            <TriangleAlert size={15} aria-hidden /> {name}
          </>
        }
        title={t.title}
        closeLabel={t.cancel}
        actions={
          <>
            <button type="submit" form="delete-server-form" className="danger-solid" disabled={!matches || pending}>
              {pending ? t.working : t.button}
            </button>
            <button type="button" className="secondary" onClick={close} disabled={pending}>
              {t.cancel}
            </button>
          </>
        }
      >
        <form
          id="delete-server-form"
          className="stack reset-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!matches) return;
            setFailed(false);
            setPending(true);
            const result = await deleteServerAction(id, typed).catch(() => ({ error: "failed" as const, gone: false }));
            if (!result.error) {
              // A full load: the overview starts with the banner that has the way back.
              return window.location.assign(result.gone ? "/dashboard" : `/dashboard/servers/${id}`);
            }
            setFailed(true);
            setPending(false);
          }}
        >
          <p className="queue-text">{text}</p>
          {paid && <p className="notice warn">{paid}</p>}
          {filesHref && (
            <a className="small" href={filesHref}>
              {t.saveFirst}
            </a>
          )}
          <label className="stack-tight">
            <span>
              {t.typeName} <strong>{name}</strong>
            </span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} disabled={pending} />
          </label>
          {failed && <p className="error">{t.failed}</p>}
        </form>
      </NoticeDialog>
    </>
  );
}
