"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { ImagePlus, MessageCircle, Send, Trash2, UserRound, X } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import { askForPersonAction, deleteSupportMessage, sendSupportMessage } from "@/app/dashboard/support/actions";
import CopyButton from "./CopyButton";
import type { ChatMessage, ChatRate, ChatState, SendError } from "@/lib/support";

type Props = {
  t: Messages["support"];
  initial: ChatState;
  /** Set when an admin answers this user's chat. */
  chat?: string;
  /** What the other side is called above their messages. */
  otherName: string;
  maxLength: number;
  rate: ChatRate;
  /** There were unread messages, which opening the chat marks read, so the badges should update. */
  hadUnread: boolean;
  /** `initial` was loaded ahead without marking the chat read: its first poll does that. */
  peeked?: boolean;
  /** A message written ahead for the user, put in the box to send or change (an empty box only). */
  draft?: string;
};

const UNSENT_KEY = "support-unsent";
const POLL_MS = 4000;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** Photos bigger than this, or wider or taller than SHRINK_PX, are shrunk before sending. */
const SHRINK_BYTES = 1.5 * 1024 * 1024;
const SHRINK_PX = 2048;

/**
 * Phone photos are often several megabytes: send them as a JPEG at most
 * SHRINK_PX across instead. Screenshots and GIFs (which may move) stay as they are.
 */
async function shrink(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, SHRINK_PX / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= SHRINK_BYTES) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    return blob && blob.size < file.size ? new File([blob], "image.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

function merge(list: ChatMessage[], more: ChatMessage[]) {
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const m of more) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/** The chat window: messages that update every few seconds while the page is visible, and a box to write in. */
export default function SupportChat({ t, initial, chat, otherName, maxLength, rate, hadUnread, peeked = false, draft }: Props) {
  const router = useRouter();
  const [messages, setMessages] = useState(initial.messages);
  const [seenAt, setSeenAt] = useState(initial.seenAt);
  const [bot, setBot] = useState(initial.bot);
  const [text, setText] = useState(draft ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picture, setPicture] = useState<{ file: File; url: string } | null>(null);
  // A chat picture opened large over the page (Fiq asked 2026-11-18: not in a new tab).
  const [zoomed, setZoomed] = useState<string | null>(null);
  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setZoomed(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomed]);
  const fileInput = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true); // keep the newest message in view unless the reader scrolled up
  const [synced, setSynced] = useState(!peeked);
  const last = messages.at(-1)?.at;
  const staff = chat !== undefined;

  // Tell the top bar and the admin tabs that this chat has been read.
  useEffect(() => {
    if (!hadUnread || !synced) return;
    window.dispatchEvent(new Event("support-read"));
    router.refresh();
  }, [hadUnread, synced, router]);

  const poll = useCallback(async () => {
    const params = new URLSearchParams({ since: last ?? new Date(0).toISOString() });
    if (chat) params.set("chat", chat);
    try {
      const res = await fetch(`/api/support?${params}`, { cache: "no-store" });
      if (!res.ok) return;
      const state = (await res.json()) as ChatState;
      setSeenAt(state.seenAt);
      if (state.bot) setBot(state.bot);
      const gone = new Set(state.deleted ?? []);
      if (state.messages.length > 0 || gone.size > 0) {
        setMessages((list) => merge(list, state.messages).filter((m) => !gone.has(m.id)));
      }
    } catch {
      // Offline for a moment; the next poll catches up.
    }
  }, [chat, last]);

  // A chat loaded ahead (or opened again) may be behind: catch up and mark it read right away.
  const first = useRef(poll);
  useEffect(() => {
    void first.current().then(() => setSynced(true));
  }, []);

  // What the user was sending when they turned out to be signed out.
  useEffect(() => {
    const unsent = staff ? null : sessionStorage.getItem(UNSENT_KEY);
    if (!unsent) return;
    sessionStorage.removeItem(UNSENT_KEY);
    setText((now) => (now.trim() ? now : unsent));
  }, [staff]);

  // A message written ahead arrives (or changes) while the chat is open: put it in an empty box.
  useEffect(() => {
    if (!draft) return;
    setText((now) => (now.trim() ? now : draft));
    input.current?.focus();
  }, [draft]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void poll();
    };
    const timer = setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [poll]);

  useLayoutEffect(() => {
    const el = log.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, seenAt]);

  useEffect(() => () => {
    if (picture) URL.revokeObjectURL(picture.url);
  }, [picture]);

  function errorText(e: SendError) {
    const n = { tooMany: rate.count, imageTooMany: rate.images, imageTooBig: rate.imageMb }[e as string] ?? maxLength;
    return format(t.errors[e], { n, minutes: rate.minutes });
  }

  function attach(file: File | undefined | null) {
    if (!file) return;
    setError(null);
    if (!IMAGE_TYPES.includes(file.type)) return setError(errorText("imageType"));
    setPicture({ file, url: URL.createObjectURL(file) });
    input.current?.focus();
  }

  async function sendPicture(file: File, body: string) {
    const ready = await shrink(file);
    if (ready.size > rate.imageMb * 1024 * 1024) return { ok: false as const, error: "imageTooBig" as const };
    const form = new FormData();
    form.set("image", ready);
    form.set("text", body);
    if (chat) form.set("chat", chat);
    const res = await fetch("/api/support/image", { method: "POST", body: form });
    if (res.status === 401) return { ok: false as const, error: "signedOut" as const };
    return (await res.json()) as Awaited<ReturnType<typeof sendSupportMessage>>;
  }

  async function send() {
    if (sending) return;
    const body = text.trim();
    if (!body && !picture) return;
    setSending(true);
    setError(null);
    try {
      const result = picture ? await sendPicture(picture.file, body) : await sendSupportMessage(body, chat);
      if (result.ok) {
        stick.current = true;
        setMessages((list) => merge(list, [result.message]));
        // The bot starts on it right away; the next poll confirms.
        if (!staff && bot?.on) setBot({ on: true, waiting: true });
        setText("");
        setPicture(null);
      } else if (result.error === "signedOut") {
        // Kept for after signing in again, so the message isn't typed twice.
        sessionStorage.setItem(UNSENT_KEY, body);
        router.push("/login?callbackUrl=/dashboard/support");
      } else {
        setError(errorText(result.error));
      }
    } catch {
      setError(t.errors.failed);
    } finally {
      setSending(false);
      input.current?.focus();
    }
  }

  async function remove(m: ChatMessage) {
    if (!chat || !window.confirm(t.deleteConfirm)) return;
    try {
      const result = await deleteSupportMessage(chat, m.id);
      if (result.ok) setMessages((list) => list.filter((x) => x.id !== m.id));
      else setError(t.deleteFailed);
    } catch {
      setError(t.deleteFailed);
    }
  }

  async function askPerson() {
    try {
      await askForPersonAction();
      stick.current = true;
      await poll();
    } catch {
      setError(t.errors.failed);
    }
  }

  const mine = (m: ChatMessage) => m.fromStaff === staff;
  const lastMine = [...messages].reverse().find(mine);
  const lastIsMine = messages.length > 0 && messages.at(-1) === lastMine;

  return (
    <section className="card chat">
      {!staff && (bot?.on || bot?.person) && (
        <div className="chat-bot-badge">
          {bot.on ? (
            <button type="button" className="chat-bot-ask secondary" onClick={() => void askPerson()}>
              <UserRound size={16} aria-hidden /> {t.askPerson}
            </button>
          ) : (
            <button type="button" className="chat-bot-icon person" aria-label={t.personHint}>
              <UserRound size={18} aria-hidden />
            </button>
          )}
          {bot.person && !bot.on && (
            <div className="chat-bot-pop" role="note">
              <p className="small">{t.personHint}</p>
            </div>
          )}
        </div>
      )}
      <div
        className="chat-log"
        ref={log}
        role="log"
        aria-live="polite"
        aria-label={t.title}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {messages.length === 0 ? (
          <div className="chat-empty">
            <span className="chat-empty-icon"><MessageCircle size={28} aria-hidden /></span>
            <strong>{staff ? t.staffEmptyTitle : t.emptyTitle}</strong>
            <p className="muted small">{staff ? t.staffEmptyHint : t.emptyHint}</p>
            {!staff && (
              <div className="chat-suggestions">
                {t.suggestions.map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => { setText(s); input.current?.focus(); }}>
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <ol className="chat-messages">
            {messages.map((m, i) => {
              const own = mine(m);
              const first = i === 0 || messages[i - 1].fromStaff !== m.fromStaff || !messages[i - 1].bot !== !m.bot;
              return (
                <li key={m.id} className={`chat-msg${own ? " own" : ""}${m.fromStaff ? " staff" : ""}${m.bot ? " bot" : ""}${first ? " first" : ""}`}>
                  {first && <span className="chat-author">{m.bot ? t.bot : own ? t.you : otherName}</span>}
                  <div className="chat-row">
                    <div className={`chat-bubble${m.image ? " with-image" : ""}`}>
                      {m.image && (
                        <a
                          className="chat-image"
                          href={m.image}
                          title={t.openImage}
                          onClick={(e) => {
                            if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
                            e.preventDefault();
                            setZoomed(m.image ?? null);
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element -- a private picture, not an optimizable asset */}
                          <img
                            src={m.image}
                            alt={t.photo}
                            loading="lazy"
                            onLoad={() => {
                              const el = log.current;
                              if (el && stick.current) el.scrollTop = el.scrollHeight;
                            }}
                          />
                        </a>
                      )}
                      {m.body && <p>{m.body}</p>}
                      {m.log && (
                        <details className="chat-console">
                          <summary>{format(t.consoleLog, { n: m.log.text.split("\n").length })}</summary>
                          <pre>{m.log.text}</pre>
                          <div className="row">
                            <CopyButton text={m.log.text} label={t.consoleCopy} copiedLabel={t.consoleCopied} />
                            <Link
                              className="button secondary small"
                              href={staff ? `/admin/servers/${m.log.server}` : `/dashboard/servers/${m.log.server}/console`}
                            >
                              {t.consoleServer}
                            </Link>
                          </div>
                        </details>
                      )}
                    </div>
                    {staff && (
                      <button type="button" className="chat-delete" onClick={() => void remove(m)} aria-label={t.deleteMessage} title={t.deleteMessage}>
                        <Trash2 size={15} aria-hidden />
                      </button>
                    )}
                  </div>
                  <span className="chat-time">
                    {m.time}
                    {lastIsMine && m === lastMine && seenAt && seenAt >= m.at ? ` · ${t.seen}` : ""}
                  </span>
                </li>
              );
            })}
            {!staff && bot?.waiting && (
              <li className="chat-msg staff bot first chat-typing" aria-live="polite">
                <div className="chat-row">
                  <div className="chat-bubble"><p className="muted"><span className="chat-spinner" aria-hidden /> {t.botWriting}</p></div>
                </div>
              </li>
            )}
          </ol>
        )}
      </div>
      {picture && (
        <div className="chat-attachment">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
          <img src={picture.url} alt={t.photo} />
          <span className="muted small break">{picture.file.name}</span>
          <button type="button" className="secondary chat-attachment-remove" onClick={() => setPicture(null)} aria-label={t.removeAttachment} title={t.removeAttachment}>
            <X size={16} aria-hidden />
          </button>
        </div>
      )}
      <form
        className="chat-form"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          const file = e.dataTransfer.files[0];
          if (!file) return;
          e.preventDefault();
          attach(file);
        }}
      >
        <input
          ref={fileInput}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          hidden
          onChange={(e) => {
            attach(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button type="button" className="secondary chat-attach" onClick={() => fileInput.current?.click()} aria-label={t.attach} title={t.attach}>
          <ImagePlus size={18} aria-hidden />
        </button>
        <textarea
          ref={input}
          name="message"
          value={text}
          rows={2}
          maxLength={maxLength}
          placeholder={staff ? t.staffPlaceholder : t.placeholder}
          aria-label={t.placeholder}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const file = [...e.clipboardData.files].find((f) => IMAGE_TYPES.includes(f.type));
            if (!file) return;
            e.preventDefault();
            attach(file);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button type="submit" disabled={sending || (!text.trim() && !picture)} aria-label={t.send}>
          <Send size={18} aria-hidden /> <span className="hide-phone">{sending ? t.sending : t.send}</span>
        </button>
      </form>
      <div className="chat-foot">
        {error ? <p className="error small" role="alert">{error}</p> : <p className="muted small hide-phone">{t.keys} {t.attachHint}</p>}
        {text.length > maxLength - 200 && <span className="muted small">{text.length}/{maxLength}</span>}
      </div>
      {zoomed &&
        createPortal(
          <div className="image-zoom" role="dialog" aria-modal="true" aria-label={t.photo} onClick={() => setZoomed(null)}>
            <button type="button" className="image-zoom-close" onClick={() => setZoomed(null)} aria-label={t.closeImage} title={t.closeImage}>
              <X size={26} aria-hidden />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- a private picture, not an optimizable asset */}
            <img src={zoomed} alt={t.photo} onClick={(e) => e.stopPropagation()} />
          </div>,
          document.body,
        )}
    </section>
  );
}
