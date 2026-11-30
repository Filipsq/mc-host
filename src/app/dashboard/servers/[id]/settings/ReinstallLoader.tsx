"use client";

import { useState, useTransition } from "react";
import { Wrench } from "lucide-react";
import { reinstallLoaderAction } from "../../actions";
import type { Messages } from "@/i18n/messages";

/**
 * "Zainstaluj Forge od nowa": the fallback for a Forge or NeoForge server whose
 * loader lost files, when the agent's own repair (agent/loaderfix.go) didn't catch it.
 */
export default function ReinstallLoader({ serverId, loader, t }: { serverId: string; loader: string; t: Messages["settings"]["reinstallLoader"] }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<"done" | "queued" | "failed">();
  const say = (text: string) => text.replaceAll("{loader}", loader);
  return (
    <section className="card stack">
      <strong>{t.title}</strong>
      <span className="muted small">{say(t.text)}</span>
      <div>
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => {
            if (!confirm(say(t.confirm))) return;
            setResult(undefined);
            startTransition(async () => {
              try {
                const res = await reinstallLoaderAction(serverId);
                setResult(res.error ? "failed" : res.queued ? "queued" : "done");
              } catch {
                setResult("failed");
              }
            });
          }}
        >
          <Wrench size={16} aria-hidden /> {pending ? t.working : say(t.button)}
        </button>
      </div>
      {result && <p className={result === "failed" ? "error" : "small"}>{say(t[result])}</p>}
    </section>
  );
}
