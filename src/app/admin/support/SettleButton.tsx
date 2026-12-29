"use client";

import type { Messages } from "@/i18n/messages";
import { settleChatAction, unsettleChatAction } from "./actions";

// Settling a chat takes it off the list, and the next one's button moves under the cursor:
// a double click would settle that one too.
const AGAIN_MS = 700;
let clickedAt = 0;

type Props = {
  userId: string;
  /** The chat waits for an answer: "Załatwione" ends that. Otherwise the button is "Jednak czeka". */
  waits: boolean;
  lastMessageAt: Date;
  t: Messages["support"]["admin"];
};

export default function SettleButton({ userId, waits, lastMessageAt, t }: Props) {
  return (
    <form
      action={waits ? settleChatAction.bind(null, userId, lastMessageAt.toISOString()) : unsettleChatAction.bind(null, userId)}
      onSubmit={(e) => {
        if (Date.now() - clickedAt < AGAIN_MS) e.preventDefault();
        else clickedAt = Date.now();
      }}
    >
      <button type="submit" className="secondary small nowrap" title={waits ? t.settleHint : t.unsettleHint}>
        {waits ? `✓ ${t.settle}` : t.unsettle}
      </button>
    </form>
  );
}
