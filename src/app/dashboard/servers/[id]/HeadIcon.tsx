"use client";

import { useEffect } from "react";
import type { Edition } from "@prisma/client";
import { Loader2, Pencil } from "lucide-react";
import ServerIcon from "@/components/ServerIcon";
import { toast } from "@/components/toast";
import { useIconUpload } from "./useIconUpload";

type Props = { id: string; edition: Edition; icon: string | null; editable: boolean; t: { change: string; saved: string; invalid: string; failed: string } };

/** The server's picture at the top of the panel, the one players see; a click picks another. */
export default function HeadIcon({ id, edition, icon, editable, t }: Props) {
  const { state, pending, pick } = useIconUpload(id);
  useEffect(() => {
    if (state.icon) toast(t.saved);
    if (state.error) toast(state.error === "iconInvalid" ? t.invalid : t.failed, true);
  }, [state, t]);
  const picture = <ServerIcon id={id} edition={edition} icon={icon} size={44} />;
  if (!editable) return <span className="server-head-icon">{picture}</span>;
  return (
    <label className="server-head-icon" title={t.change}>
      {picture}
      <input className="visually-hidden" type="file" accept="image/*" disabled={pending} onChange={pick} aria-label={t.change} />
      <span className="head-pencil" aria-hidden>
        {pending ? <Loader2 size={13} className="spin" /> : <Pencil size={13} />}
      </span>
    </label>
  );
}
