"use client";

import Link from "next/link";
import { useState } from "react";
import { Box, Check, ChevronDown, ChevronRight, Package, Shapes } from "lucide-react";
import { mayLeave } from "@/components/useUnsaved";
import type { Messages } from "@/i18n/messages";
import { isDowngrade } from "@/lib/settings";
import { changeVersionAction } from "../actions";
import { useServerJob } from "./JobProvider";
import QuickPop from "./QuickPop";
import { useShowCurrent } from "./quickEdit";

type Props = {
  id: string;
  /** What the button says: "Klasyczny · Najnowsza (26.4.1)". */
  label: string;
  versions: string[]; // empty when the version isn't up to the owner
  version: string;
  latestLabel: string;
  /** Said instead of the list when something else decides the version. */
  note?: string;
  modLoader: boolean;
  /** Where to change the pack and the server's type, for those who may. */
  links: { pack?: string; type?: string };
  t: Pick<Messages["settings"], "version" | "versionConfirmTitle" | "versionConfirmSubmit" | "versionConfirm" | "modsVersionConfirm" | "downgradeConfirm" | "errors"> & {
    type: string;
    pack: string;
    failed: string;
  };
};

/** The server's type and version at the top of the panel: a click opens the versions, picking one changes it. */
export default function VersionMenu({ id, label, versions, version, latestLabel, note, modLoader, links, t }: Props) {
  const { ask, watch } = useServerJob();
  const [error, setError] = useState<string | null>(null);
  const name = (v: string) => (v === "LATEST" ? latestLabel : v);

  const change = async (to: string) => {
    if (!mayLeave()) return;
    setError(null);
    const text = modLoader ? t.modsVersionConfirm : isDowngrade(version, to) ? t.downgradeConfirm : t.versionConfirm;
    const go = await ask({ title: t.versionConfirmTitle.replace("{version}", name(to)), text, submit: t.versionConfirmSubmit });
    if (!go) return;
    const result = await changeVersionAction(id, to, go.backup).catch(() => null);
    if (!result) setError(t.failed);
    else if (result.error) setError(t.errors[result.error]);
    else watch();
  };

  return (
    <>
      <QuickPop
        className="chip chip-go"
        tone="game"
        title={t.version}
        fallback={links.type ?? `/dashboard/servers/${id}/settings`}
        button={
          <>
            <Box size={15} aria-hidden /> {label} <ChevronDown size={15} aria-hidden />
          </>
        }
      >
        {(close) => (
          <>
            {note && <p className="quick-pop-note small muted">{note}</p>}
            {versions.length > 0 && (
              <Versions
                versions={versions}
                version={version}
                name={name}
                onPick={(v) => {
                  close();
                  if (v !== version) void change(v);
                }}
              />
            )}
            {(links.pack || links.type) && (
              <div className="quick-pop-links">
                {links.pack && (
                  <Link href={links.pack} className="quick-pop-row" onClick={close}>
                    <span>
                      <Package size={16} aria-hidden /> {t.pack}
                    </span>
                    <ChevronRight size={16} aria-hidden />
                  </Link>
                )}
                {links.type && (
                  <Link href={links.type} className="quick-pop-row" onClick={close}>
                    <span>
                      <Shapes size={16} aria-hidden /> {t.type}
                    </span>
                    <ChevronRight size={16} aria-hidden />
                  </Link>
                )}
              </div>
            )}
          </>
        )}
      </QuickPop>
      {error && <p className="error small">{error}</p>}
    </>
  );
}

function Versions({ versions, version, name, onPick }: { versions: string[]; version: string; name: (v: string) => string; onPick: (v: string) => void }) {
  const list = useShowCurrent<HTMLDivElement>();
  return (
    <div ref={list} className="quick-pop-list">
      {versions.map((v) => (
        <button key={v} type="button" className="quick-pop-row" aria-pressed={v === version} onClick={() => onPick(v)}>
          <span>{name(v)}</span>
          {v === version && <Check size={17} aria-hidden />}
        </button>
      ))}
    </div>
  );
}
