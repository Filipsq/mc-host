"use client";

import { useState, useTransition } from "react";
import { saveLoaderVersionAction } from "../../actions";
import { useServerJob } from "../JobProvider";
import type { Messages } from "@/i18n/messages";

type Props = {
  serverId: string;
  loader: string; // "NeoForge"
  builds: string[]; // newest first; empty when the loader's site didn't answer
  picked: string; // "" for the automatic one
  installed?: string; // what the server has installed now, when known
  saved: boolean; // back from changing it
  pack: boolean; // a mod pack: the automatic build is the pack's own
  t: Messages["settings"]["loaderVersion"];
};

/** Picks the build of Fabric, Forge or NeoForge the server runs; the world and mods stay. */
export default function LoaderVersion({ serverId, loader, builds, picked, installed, saved, pack, t }: Props) {
  const [pending, startTransition] = useTransition();
  const [build, setBuild] = useState(picked);
  const [result, setResult] = useState<"done" | keyof Props["t"]["errors"] | undefined>(saved ? "done" : undefined);
  const { ask, watch } = useServerJob();
  const say = (text: string) => text.replaceAll("{loader}", loader).replaceAll("{version}", build || (pack ? t.autoPack : t.auto));
  // A pick that's no longer listed (or a list that didn't load) stays selectable.
  const options = picked && !builds.includes(picked) ? [picked, ...builds] : builds;

  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const go = await ask({ title: say(t.title), text: say(t.confirm), submit: t.save });
        if (!go) return;
        setResult(undefined);
        startTransition(async () => {
          const res = await saveLoaderVersionAction(serverId, build, go.backup).catch(() => ({ error: "failed" as const }));
          if (res.error) setResult(res.error);
          else watch();
        });
      }}
    >
      <label>
        <strong>{say(t.title)}</strong>
        <select
          value={build}
          disabled={pending}
          onChange={(e) => {
            setBuild(e.target.value);
            setResult(undefined);
          }}
        >
          <option value="">{pack ? t.autoPack : t.auto}</option>
          {options.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        {installed && <span className="small">{t.installed.replace("{version}", installed)}</span>}
        <span className="muted small">{say(pack ? t.hintPack : t.hint)}</span>
      </label>
      {builds.length === 0 && <p className="notice warn small">{say(t.noList)}</p>}
      <div>
        <button type="submit" className="secondary" disabled={pending || (!build && !picked)}>
          {pending ? t.saving : build && build === picked ? t.again : t.save}
        </button>
      </div>
      {result && <p className={result === "done" ? "small" : "error"}>{result === "done" ? t.done : say(t.errors[result])}</p>}
    </form>
  );
}
