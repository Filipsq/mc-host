"use client";

import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { rebuildBedrockAction, type RebuildState } from "./actions";
import type { Messages } from "@/i18n/messages";
import { format } from "@/i18n/messages";

/** Rebuilds the Bedrock and crossplay servers' containers, on one machine or all (see rebuildBedrockAction). */
export default function RebuildBedrock({ t, machines }: { t: Messages["admin"]["bedrockRebuild"]; machines: string[] }) {
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<RebuildState>({});
  const [node, setNode] = useState("");
  return (
    <div className="card stack">
      <h3>{t.title}</h3>
      <p className="muted small">{t.hint}</p>
      <label>
        {t.machine}
        <select value={node} disabled={pending} onChange={(e) => setNode(e.target.value)}>
          <option value="">{t.allMachines}</option>
          {machines.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
      </label>
      <div>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (confirm(node ? format(t.confirmOne, { machine: node }) : t.confirm)) startTransition(async () => setState(await rebuildBedrockAction(node)));
          }}
        >
          <RefreshCw size={16} aria-hidden /> {pending ? t.working : t.button}
        </button>
      </div>
      {state.rebuilt !== undefined && (
        <p className={state.failed ? "notice warn" : "notice"}>{format(state.failed ? t.doneFailed : t.done, { n: state.rebuilt, failed: state.failed ?? 0 })}</p>
      )}
    </div>
  );
}
