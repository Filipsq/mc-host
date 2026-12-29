"use client";

import { useEffect, useState } from "react";
import type { Edition } from "@prisma/client";
import EditionIcon from "./EditionIcon";

const EVENT = "server-icon";
type Changed = { id: string; icon: string };

/** Tells every ServerIcon on the page that the server has just got a new picture. */
export const announceIcon = (id: string, icon: string) => window.dispatchEvent(new CustomEvent<Changed>(EVENT, { detail: { id, icon } }));

/**
 * The picture players see beside the server in Minecraft, or its game's block
 * when it has none. `icon` is the picture's version (src/lib/serverIcon.ts);
 * `size` is the block's, the picture fills what is around it.
 */
export default function ServerIcon({ id, edition, icon, size }: { id: string; edition: Edition; icon: string | null; size: number }) {
  // Just saved on this page, shown until the page itself comes with a newer one.
  const [saved, setSaved] = useState<{ icon: string; before: string | null } | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const { id: target, icon: now } = (e as CustomEvent<Changed>).detail;
      if (target === id) setSaved({ icon: now, before: icon });
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [id, icon]);

  const shown = saved && (icon === saved.before || icon === null) ? saved.icon : icon;
  if (!shown || shown === broken) return <EditionIcon edition={edition} size={size} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="own-icon" src={`/api/servers/${id}/icon?v=${shown}`} alt="" width={64} height={64} onError={() => setBroken(shown)} />;
}
