"use client";

import type { Messages } from "@/i18n/messages";
import { useIconUpload } from "../useIconUpload";

export default function IconForm({ serverId, t }: { serverId: string; t: Messages["settings"] }) {
  const { state, pending, pick } = useIconUpload(serverId);

  return (
    <div className="card stack">
      <label>
        {t.icon}
        <input name="icon-upload" type="file" accept="image/*" disabled={pending} onChange={pick} />
        <span className="muted small">{t.iconHint}</span>
      </label>
      {pending && <p className="muted small">{t.saving}</p>}
      {state.icon && <p className="small">{t.iconSaved}</p>}
      {state.error && <p className="error">{state.error === "iconInvalid" ? t.iconInvalid : t.errors.applyFailed}</p>}
    </div>
  );
}
