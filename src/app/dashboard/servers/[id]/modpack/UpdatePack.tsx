"use client";

import { startTransition, useActionState, useEffect } from "react";
import { useServerJob } from "../JobProvider";
import { updatePackAction } from "../type/actions";
import { format, type Messages } from "@/i18n/messages";

/** "Zaktualizuj paczkę": the pack's newest version, keeping the world and the owner's own mods. */
export default function UpdatePack({ id, title, version, link, t }: { id: string; title: string; version: string; link?: string; t: Messages["modpackPage"]["update"] }) {
  const [state, action, pending] = useActionState(updatePackAction.bind(null, id), {});
  const { ask, watch } = useServerJob();
  useEffect(() => {
    if (state.started) watch();
  }, [state, watch]);
  return (
    <form
      action={action}
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const go = await ask({ title: t.title, text: format(t.confirm, { title }), submit: t.submit });
        if (!go) return;
        const data = new FormData();
        data.set("backup", go.backup ? "on" : "off");
        startTransition(() => action(data));
      }}
    >
      <h2 className="card-title">{t.title}</h2>
      <p className="muted">{format(t.intro, { title, version })}</p>
      {state.error && (
        <p className={state.error === "upToDate" ? "notice" : "error"}>
          {format(t.errors[state.error], { version: state.version ?? "", game: state.game ?? "" })}
        </p>
      )}
      {link && (
        <p className="muted">
          <a href={link} target="_blank" rel="noopener noreferrer">{t.link}</a>
        </p>
      )}
      <button type="submit" disabled={pending}>
        {pending ? t.updating : t.submit}
      </button>
    </form>
  );
}
