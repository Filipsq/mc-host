"use client";

import { useTransition } from "react";
import { useServerJob } from "../JobProvider";
import { undoChangeAction } from "./actions";

/** "Cofnij zmianę", asking first: the server restarts on its old world if it's on. */
export default function UndoButton({ id, label, pendingLabel, question }: { id: string; label: string; pendingLabel: string; question: string }) {
  const [pending, startTransition] = useTransition();
  const { ask, watch } = useServerJob();
  return (
    <button
      type="button"
      className="secondary"
      disabled={pending}
      onClick={async () => {
        const go = await ask({ title: label, text: question, submit: label });
        if (!go) return;
        startTransition(async () => {
          // A change that can't be undone sends the browser to a page saying why.
          await undoChangeAction(id, go.backup);
          watch();
        });
      }}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}
