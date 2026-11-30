"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeModsAndStartAction } from "../actions";
import MissingLibsDialog, { type MissingLib, type MissingLibsT } from "./MissingLibsDialog";

/**
 * After a start that stopped because a mod needs a library the server can't
 * get: a window names the mod and the library, and offers to remove the mod
 * and start. Shown once per crash (`crash`, when that run started); "no" sends
 * the owner to the mods list.
 */
export default function MissingLibsPrompt({ id, crash, libs, version, t }: { id: string; crash: string; libs: MissingLib[]; version: string; t: MissingLibsT }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const seenKey = `missing-libs:${id}`;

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
    <MissingLibsDialog
      open={open}
      when="crash"
      libs={libs}
      version={version}
      pending={pending}
      error={error}
      onYes={() =>
        startTransition(async () => {
          setError(undefined);
          const res = await removeModsAndStartAction(
            id,
            libs.map((l) => l.mod),
          ).catch(() => ({ error: "failed" as const }));
          if (res.error) return setError(res.error === "notFound" ? t.notFound : t.failed);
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
