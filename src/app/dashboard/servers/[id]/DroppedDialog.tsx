"use client";

import { useState } from "react";
import { PackageX } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import NoticeDialog from "./NoticeDialog";

/**
 * After a version or type change took plugins and mods off the server
 * because they have no build for the new Minecraft: a window in the middle
 * of the screen, so the owner sees what went before playing.
 */
export default function DroppedDialog({ list, t }: { list: string; t: Messages["plugins"] }) {
  const [open, setOpen] = useState(true);
  return (
    <NoticeDialog
      open={open}
      onClose={() => setOpen(false)}
      tone="error"
      badge={
        <>
          <PackageX size={20} aria-hidden /> {t.droppedBadge}
        </>
      }
      title={t.droppedTitle}
      closeLabel={t.droppedOk}
      actions={
        <button type="button" autoFocus onClick={() => setOpen(false)}>
          {t.droppedOk}
        </button>
      }
    >
      <p className="queue-text">{format(t.droppedOnVersion, { list: list.slice(0, 300) })}</p>
    </NoticeDialog>
  );
}
