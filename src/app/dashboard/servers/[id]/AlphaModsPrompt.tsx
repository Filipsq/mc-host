"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { enableAlphaModsAction } from "../actions";
import AlphaModsDialog, { type AlphaT } from "./AlphaModsDialog";

/**
 * After a start that stopped on a mod with only alpha builds: a window asks the
 * owner whether to allow alpha mods on this server and start it. Shown once per
 * crash (`crash`, when that run started); "no" sends them to the mods list.
 */
export default function AlphaModsPrompt({ id, crash, mods, t }: { id: string; crash: string; mods: string[]; t: AlphaT }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const seenKey = `alpha-mods:${id}`;

  useEffect(() => {
    let seen: string | null = null;
    try {
      seen = sessionStorage.getItem(seenKey);
    } catch {}
    if (seen !== crash) setOpen(true);
  }, [seenKey, crash]);

  function remember() {
    try {
      sessionStorage.setItem(seenKey, crash);
    } catch {}
  }

  return (
    <AlphaModsDialog
      open={open}
      when="crash"
      mods={mods}
      pending={pending}
      error={failed ? t.failed : undefined}
      onYes={() =>
        startTransition(async () => {
          setFailed(false);
          const res = await enableAlphaModsAction(id).catch(() => ({ error: "failed" as const }));
          if (res.error) return setFailed(true);
          remember();
          setOpen(false);
          router.refresh();
        })
      }
      onNo={() => {
        remember();
        setOpen(false);
        router.push(`/dashboard/servers/${id}/plugins`);
      }}
      t={t}
    />
  );
}
