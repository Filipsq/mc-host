"use client";

import { useTransition } from "react";
import { useServerJob } from "../JobProvider";
import { enableMinigamesAction, leaveMinigamesAction } from "./actions";

/** Turns Minigames on (`text` for the window that asks first) or goes back; the change's window takes over. */
export default function SwitchButton({ id, on, text, label, pendingLabel }: { id: string; on: boolean; text?: string; label: string; pendingLabel: string }) {
  const [pending, startTransition] = useTransition();
  const { ask, watch } = useServerJob();
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          const go = on ? await ask({ title: label, text: text ?? "", submit: label }) : { backup: false };
          if (!go) return;
          startTransition(async () => {
            await (on ? enableMinigamesAction(id, go.backup) : leaveMinigamesAction(id));
            watch();
          });
        }}
      >
        {pending ? pendingLabel : label}
      </button>
    </div>
  );
}
