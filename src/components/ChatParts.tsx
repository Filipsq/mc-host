import { Reply, X } from "lucide-react";
import { REACTIONS, type Reaction, type Reactions } from "@/lib/chatMessages";

// Pieces of a message both chats show (SupportChat.tsx, LobbyChat.tsx).

/** Shows behind a message pulled to the right (useSwipeReply.ts). */
export function SwipeMark() {
  return <span className="chat-swipe" aria-hidden><Reply size={18} /></span>;
}

/** The message this one answers. `onShow` goes to it, when it's on the list. */
export function Quoted({ author, text, gone, title, onShow }: { author: string; text: string; /** Said instead, once it was deleted. */ gone?: string; title: string; onShow?: () => void }) {
  return (
    <button type="button" className="chat-quoted" aria-disabled={!onShow} title={onShow ? title : undefined} onClick={onShow}>
      {gone ? (
        <em>{gone}</em>
      ) : (
        <>
          <strong>{author}</strong>
          <span>{text}</span>
        </>
      )}
    </button>
  );
}

/** The emojis to pick from. */
export function EmojiBar({ mine, onPick }: { mine?: Reaction; onPick: (emoji: Reaction) => void }) {
  return (
    <div className="chat-emojis">
      {REACTIONS.map((e) => (
        <button key={e} type="button" aria-pressed={e === mine} onClick={() => onPick(e)}>
          {e}
        </button>
      ))}
    </div>
  );
}

/** The emojis given, with their counts; pressing one gives the same or takes it back. */
export function ReactionChips({ reactions, disabled, onPick }: { reactions?: Reactions; disabled?: boolean; onPick: (emoji: Reaction) => void }) {
  if (!reactions?.length) return null;
  return (
    <div className="chat-reactions">
      {reactions.map((r) => (
        <button
          key={r.emoji}
          type="button"
          aria-pressed={!!r.mine}
          aria-label={`${r.emoji} ${r.n}: ${r.by.join(", ")}`}
          title={r.by.join(", ") + (r.n > r.by.length ? ` +${r.n - r.by.length}` : "")}
          disabled={disabled}
          onClick={() => onPick(r.emoji)}
        >
          {r.emoji} <span className="tabular">{r.n}</span>
        </button>
      ))}
    </div>
  );
}

/** Above the box while an answer to a message is being written. */
export function ReplyBar({ label, text, cancel, onCancel }: { label: string; text: string; cancel: string; onCancel: () => void }) {
  return (
    <div className="chat-replying">
      <Reply size={18} aria-hidden />
      <span className="small">
        <strong>{label}</strong>
        <span className="muted">{text}</span>
      </span>
      <button type="button" aria-label={cancel} title={cancel} onClick={onCancel}>
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
