"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { Camera, Copy, Download, FileText, Image as Picture, MessageCircle, Paperclip, Reply, Send, SmilePlus, Trash2, UserRound, X } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import { askForPersonAction, deleteSupportMessage, reactToSupportMessage, sendSupportMessage } from "@/app/dashboard/support/actions";
import CopyButton from "./CopyButton";
import { EmojiBar, Quoted, ReactionChips, ReplyBar, SwipeMark } from "./ChatParts";
import { useSwipeReply } from "./useSwipeReply";
import { dropMessages, mergeMessages, REACTIONS, updateMessages, type Reaction, type Reactions } from "@/lib/chatMessages";
import { fileSize } from "@/lib/fileSize";
import type { ChatMessage, ChatRate, ChatState, SendError, SendResult } from "@/lib/support";

type Props = {
  t: Messages["support"];
  initial: ChatState;
  /** Set when an admin answers this user's chat. */
  chat?: string;
  /** What the other side is called above their messages. */
  otherName: string;
  maxLength: number;
  rate: ChatRate;
  /** There were unread messages, which the open chat's polls mark read, so the badges should update. */
  hadUnread: boolean;
  /** A message written ahead for the user, put in the box to send or change (an empty box only). */
  draft?: string;
};

const UNSENT_KEY = "support-unsent";
const POLL_MS = 4000;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** Photos bigger than this, or wider or taller than SHRINK_PX, are shrunk before sending. */
const SHRINK_BYTES = 1.5 * 1024 * 1024;
const SHRINK_PX = 2048;

/** iPhone photos, which most other browsers can't show, so they're turned into a JPEG. */
const HEIC = /\.(heic|heif)$/i;
const isHeic = (file: File) => /^image\/hei[cf]/.test(file.type) || HEIC.test(file.name);

/**
 * Phone photos are often several megabytes: send them as a JPEG at most
 * SHRINK_PX across instead. Screenshots and GIFs (which may move) stay as they are.
 */
async function shrink(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, SHRINK_PX / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= SHRINK_BYTES && !isHeic(file)) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    return blob && (blob.size < file.size || isHeic(file)) ? new File([blob], "image.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/**
 * Asked for any file, Android offers only the camera and its file list, never
 * the gallery (Fiq, 2026-12-27), so there the chat asks what to add first.
 * iPhones already offer photos, the camera and files by themselves.
 */
const asksWhatToAdd = () => /Android/i.test(navigator.userAgent) && "popover" in HTMLElement.prototype;

type FileResult = SendResult | { ok: false; error: "signedOut" };

/** Sends a file with how far it got (0-100) along the way, which fetch can't tell. */
function uploadFile(form: FormData, signal: AbortSignal, onProgress: (percent: number) => void) {
  return new Promise<FileResult>((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open("POST", "/api/support/file");
    req.responseType = "json";
    req.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.floor((e.loaded / e.total) * 100));
    req.onload = () => (req.response ? resolve(req.response as FileResult) : reject(new Error(`upload: ${req.status}`)));
    req.onerror = () => reject(new Error("upload failed"));
    req.onabort = () => reject(new DOMException("cancelled", "AbortError"));
    signal.addEventListener("abort", () => req.abort());
    req.send(form);
  });
}

/** Where a list starts in the middle: the first load brings at most this many (SHOWN). */
const FULL = 200;

/**
 * The chat window: messages that update every few seconds while the page is visible, and a box to
 * write in. A message is answered with its button or, on a touch screen, by pulling it to the
 * right; holding it there opens its menu with the reactions.
 */
export default function SupportChat({ t, initial, chat, otherName, maxLength, rate, hadUnread, draft }: Props) {
  const router = useRouter();
  const [messages, setMessages] = useState(initial.messages);
  const [seenAt, setSeenAt] = useState(initial.seenAt);
  const [bot, setBot] = useState(initial.bot);
  const [text, setText] = useState(draft ?? "");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A picture (with a preview url) or any other file, waiting to be sent.
  const [attached, setAttached] = useState<{ file: File; url?: string } | null>(null);
  const [reply, setReply] = useState<ChatMessage | null>(null);
  /** The message whose menu is open. */
  const [menu, setMenu] = useState<string | null>(null);
  /** The quoted message just jumped to. */
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const upload = useRef<AbortController | null>(null);
  // A chat picture opened large over the page (Fiq asked 2026-11-18: not in a new tab).
  const [zoomed, setZoomed] = useState<string | null>(null);
  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setZoomed(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomed]);
  const fileInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const attachButton = useRef<HTMLButtonElement>(null);
  const attachMenu = useRef<HTMLDivElement>(null);
  const attachTitle = useId();
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true); // keep the newest message in view unless the reader scrolled up
  const [synced, setSynced] = useState(false); // a poll told the server that everything arrived
  // The newest message that came from the server, not counting what was just sent from here:
  // the other side may have written in the meantime.
  const newest = useRef(initial.messages.at(-1)?.at);
  const staff = chat !== undefined;

  // Tell the top bar and the admin tabs that this chat has been read.
  useEffect(() => {
    if (!hadUnread || !synced) return;
    window.dispatchEvent(new Event("support-read"));
    router.refresh();
  }, [hadUnread, synced, router]);

  const poll = useCallback(async () => {
    try {
      // Asked again as long as something new came: only a poll that brings nothing new
      // tells the server that the messages arrived, which marks them read (readChat).
      let brought = false;
      for (let more = true; more; ) {
        const since = newest.current ?? new Date(0).toISOString();
        const params = new URLSearchParams({ since });
        if (chat) params.set("chat", chat);
        const res = await fetch(`/api/support?${params}`, { cache: "no-store" });
        if (!res.ok) return;
        const state = (await res.json()) as ChatState;
        setSeenAt(state.seenAt);
        if (state.bot) setBot(state.bot);
        const gone = new Set(state.deleted ?? []);
        if (state.messages.length > 0 || gone.size > 0) {
          setMessages((list) => dropMessages(updateMessages(list, state.messages, FULL), gone));
          setReply((m) => (m && gone.has(m.id) ? null : m));
        }
        const at = state.messages.at(-1)?.at;
        if (at && at > (newest.current ?? "")) newest.current = at;
        more = state.messages.some((m) => m.fromStaff !== staff && m.at > since);
        brought ||= more;
        // Closed or put aside while it loaded: they haven't seen it.
        if (more && (!log.current || document.visibilityState !== "visible")) return;
      }
      setSynced(true);
      if (brought) window.dispatchEvent(new Event("support-read"));
    } catch {
      // Offline for a moment; the next poll catches up.
    }
  }, [chat, staff]);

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
    // The messages this opened with may be behind, and aren't marked read yet.
    tick();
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
  }, [messages, seenAt, reply, menu]);

  // A menu opened on a message at the edge of the log is brought into view.
  useEffect(() => {
    if (menu) log.current?.querySelector(".chat-menu")?.scrollIntoView({ block: "nearest" });
  }, [menu]);

  useEffect(() => {
    if (!shown && !copied) return;
    const timer = setTimeout(() => {
      setShown(null);
      setCopied(null);
    }, 1600);
    return () => clearTimeout(timer);
  }, [shown, copied]);

  useEffect(() => () => {
    if (attached?.url) URL.revokeObjectURL(attached.url);
  }, [attached]);

  function errorText(e: SendError) {
    const n = { tooMany: rate.count, imageTooMany: rate.images, imageTooBig: rate.imageMb, fileTooMany: rate.files, fileTooBig: rate.fileMb, fileTotal: rate.fileTotalMb }[e as string] ?? maxLength;
    return format(t.errors[e], { n, minutes: rate.minutes, days: rate.fileDays });
  }

  function attach(file: File | undefined | null) {
    if (!file || sending) return;
    setError(null);
    const picture = IMAGE_TYPES.includes(file.type);
    // Pictures are shrunk before sending, so a big one may still fit.
    if (!picture && !isHeic(file) && file.size > rate.fileMb * 1024 * 1024) return setError(errorText("fileTooBig"));
    if (file.size === 0) return setError(errorText("fileEmpty"));
    setAttached({ file, ...(picture ? { url: URL.createObjectURL(file) } : {}) });
    input.current?.focus();
  }

  function chooseAttachment() {
    if (!asksWhatToAdd()) return fileInput.current?.click();
    // Above the button on a tablet; on a phone the menu is a sheet at the bottom.
    const from = attachButton.current!.getBoundingClientRect();
    const menu = attachMenu.current!;
    menu.style.setProperty("--x", `${from.left + window.scrollX}px`);
    menu.style.setProperty("--y", `${from.top - 8 + window.scrollY}px`);
    menu.showPopover();
  }

  function pickFrom(source: HTMLInputElement | null) {
    attachMenu.current?.hidePopover();
    source?.click();
  }

  function onPicked(e: ChangeEvent<HTMLInputElement>) {
    attach(e.target.files?.[0]);
    e.target.value = "";
  }

  async function sendAttached(file: File, body: string): Promise<FileResult> {
    const ready = IMAGE_TYPES.includes(file.type) || isHeic(file) ? await shrink(file) : file;
    // What doesn't fit as a picture in the chat (a long GIF, say) goes as a file.
    const picture = IMAGE_TYPES.includes(ready.type) && ready.size <= rate.imageMb * 1024 * 1024;
    if (ready.size > rate.fileMb * 1024 * 1024) return { ok: false, error: "fileTooBig" };
    const form = new FormData();
    form.set("text", body);
    if (chat) form.set("chat", chat);
    if (newest.current) form.set("seen", newest.current);
    if (reply) form.set("replyTo", reply.id);
    form.set(picture ? "image" : "file", ready);
    if (!picture) {
      upload.current = new AbortController();
      setProgress(0);
      return uploadFile(form, upload.current.signal, setProgress);
    }
    const res = await fetch("/api/support/image", { method: "POST", body: form });
    if (res.status === 401) return { ok: false, error: "signedOut" };
    return (await res.json()) as FileResult;
  }

  async function send() {
    if (sending) return;
    const body = text.trim();
    if (!body && !attached) return;
    setSending(true);
    setError(null);
    try {
      const result = attached ? await sendAttached(attached.file, body) : await sendSupportMessage(body, newest.current, chat, reply?.id);
      if (result.ok) {
        stick.current = true;
        setMessages((list) => mergeMessages(list, [result.message]));
        // The bot starts on it right away; the next poll confirms.
        if (!staff && bot?.on) setBot({ on: true, waiting: true });
        setText("");
        setAttached(null);
        setReply(null);
      } else if (result.error === "signedOut") {
        // Kept for after signing in again, so the message isn't typed twice.
        sessionStorage.setItem(UNSENT_KEY, body);
        router.push("/login?callbackUrl=/dashboard/support");
      } else {
        setError(errorText(result.error));
        if (result.error === "replyGone") setReply(null);
      }
    } catch (err) {
      // The sender cancelled the upload: nothing went wrong.
      if (!(err instanceof DOMException && err.name === "AbortError")) setError(t.errors.failed);
    } finally {
      setSending(false);
      setProgress(null);
      upload.current = null;
      input.current?.focus();
    }
  }

  async function remove(m: ChatMessage) {
    if (!chat || !window.confirm(t.deleteConfirm)) return;
    setMenu(null);
    try {
      const result = await deleteSupportMessage(chat, m.id);
      if (result.ok) {
        setMessages((list) => dropMessages(list, new Set([m.id])));
        setReply((r) => (r?.id === m.id ? null : r));
      } else setError(t.deleteFailed);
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

  function answer(id: string) {
    const m = messages.find((x) => x.id === id);
    if (!m) return;
    setMenu(null);
    setReply(m);
    setError(null);
    input.current?.focus();
  }

  const gestures = useSwipeReply({ onReply: answer, onHold: setMenu });

  const side = staff ? "staff" : "user";
  async function react(m: ChatMessage, emoji: Reaction) {
    setMenu(null);
    setError(null);
    const before = m.reactions?.[side];
    const put = (mine: Reaction | undefined) =>
      setMessages((list) => list.map((x) => (x.id === m.id ? { ...x, reactions: { ...x.reactions, [side]: mine } } : x)));
    const next = before === emoji ? undefined : emoji;
    put(next);
    const ok = await reactToSupportMessage(m.id, next ?? null, chat).then((r) => r.ok, () => false);
    if (ok) return;
    put(before);
    setError(t.reactFailed);
  }

  async function copy(m: ChatMessage) {
    setMenu(null);
    try {
      await navigator.clipboard.writeText(m.body);
      setCopied(m.id);
    } catch {
      // The browser refused; nothing to say.
    }
  }

  function showQuoted(id: string) {
    stick.current = false;
    log.current?.querySelector(`[data-msg="${id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    setShown(id);
  }

  const mine = (m: ChatMessage) => m.fromStaff === staff;
  /** Who wrote it, as the viewer calls them. */
  const nameOf = (m: { fromStaff: boolean; bot?: true }) => (m.bot ? t.bot : m.fromStaff === staff ? t.you : otherName);
  const chips = ({ reactions = {} }: ChatMessage): Reactions =>
    REACTIONS.flatMap((emoji) => {
      const by = (["user", "staff"] as const).filter((s) => reactions[s] === emoji);
      return by.length ? { emoji, n: by.length, by: by.map((s) => (s === side ? t.you : otherName)), ...(by.includes(side) ? { mine: true as const } : {}) } : [];
    });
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
          <ol className="chat-messages" {...gestures}>
            {messages.map((m, i) => {
              const own = mine(m);
              const opened = menu === m.id;
              const quoted = m.reply && messages.some((x) => x.id === m.reply!.id);
              const first = i === 0 || !!m.reply || messages[i - 1].fromStaff !== m.fromStaff || !messages[i - 1].bot !== !m.bot;
              return (
                <li
                  key={m.id}
                  data-msg={m.id}
                  className={`chat-msg${own ? " own" : ""}${m.fromStaff ? " staff" : ""}${m.bot ? " bot" : ""}${first ? " first" : ""}${shown === m.id ? " shown" : ""}`}
                >
                  <SwipeMark />
                  {first && <span className="chat-author">{nameOf(m)}</span>}
                  <div className="chat-row">
                    <div className={`chat-bubble${m.image ? " with-image" : ""}`}>
                      {m.reply && (
                        <Quoted
                          author={nameOf(m.reply)}
                          text={m.reply.photo ? t.photo : m.reply.text}
                          gone={m.reply.gone && t.replyRemoved}
                          title={t.replyShow}
                          onShow={quoted ? () => showQuoted(m.reply!.id) : undefined}
                        />
                      )}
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
                      {m.file && (
                        <a className="chat-file" href={m.file.url} download={m.file.name} aria-label={format(t.downloadFile, { name: m.file.name })}>
                          <FileText size={22} aria-hidden />
                          <span className="chat-file-text">
                            <strong>{m.file.name}</strong>
                            <span className="muted small">{m.file.size}</span>
                          </span>
                          <Download size={18} aria-hidden />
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
                    <button
                      type="button"
                      className="chat-act"
                      aria-label={t.react}
                      title={t.react}
                      aria-expanded={opened}
                      onClick={() => setMenu(opened ? null : m.id)}
                    >
                      <SmilePlus size={17} aria-hidden />
                    </button>
                    <button type="button" className="chat-act chat-mouse" aria-label={t.reply} title={t.reply} onClick={() => answer(m.id)}>
                      <Reply size={17} aria-hidden />
                    </button>
                    {staff && (
                      <button type="button" className="chat-act chat-mouse" onClick={() => void remove(m)} aria-label={t.deleteMessage} title={t.deleteMessage}>
                        <Trash2 size={15} aria-hidden />
                      </button>
                    )}
                  </div>
                  <ReactionChips reactions={chips(m)} onPick={(e) => void react(m, e)} />
                  {opened && (
                    <div className="chat-menu" role="group" aria-label={t.react}>
                      <EmojiBar mine={m.reactions?.[side]} onPick={(e) => void react(m, e)} />
                      {/* With a mouse these are buttons next to the message. */}
                      <div className="chat-menu-more">
                        <button type="button" className="chip" onClick={() => answer(m.id)}><Reply size={14} aria-hidden /> {t.reply}</button>
                        {m.body && (
                          <button type="button" className="chip" onClick={() => void copy(m)}><Copy size={14} aria-hidden /> {t.copy}</button>
                        )}
                        {staff && (
                          <button type="button" className="chip bad" onClick={() => void remove(m)}><Trash2 size={14} aria-hidden /> {t.deleteMessage}</button>
                        )}
                      </div>
                    </div>
                  )}
                  <span className="chat-time" role={copied === m.id ? "status" : undefined}>
                    {copied === m.id ? t.copied : m.time}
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
      {reply && (
        <ReplyBar
          label={mine(reply) && !reply.bot ? t.replyToMe : format(t.replyTo, { name: nameOf(reply) })}
          text={reply.body || reply.file?.name || (reply.image ? t.photo : "")}
          cancel={t.replyCancel}
          onCancel={() => {
            setReply(null);
            input.current?.focus();
          }}
        />
      )}
      {attached && (
        <div className="chat-attachment">
          {attached.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview
            <img src={attached.url} alt={t.photo} />
          ) : (
            <FileText size={24} aria-hidden />
          )}
          <span className="muted small">{attached.file.name}</span>
          <span className="muted small chat-attachment-size" role="status">
            {progress !== null ? `${progress}%` : fileSize(attached.file.size, document.documentElement.lang)}
          </span>
          <button
            type="button"
            className="secondary chat-attachment-remove"
            onClick={() => {
              upload.current?.abort();
              setAttached(null);
            }}
            aria-label={t.removeAttachment}
            title={t.removeAttachment}
          >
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
        <input ref={fileInput} type="file" hidden onChange={onPicked} />
        <input ref={galleryInput} type="file" accept="image/*" hidden onChange={onPicked} />
        <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={onPicked} />
        <button ref={attachButton} type="button" className="secondary chat-attach" onClick={chooseAttachment} disabled={sending} aria-label={format(t.attach, { n: rate.fileMb })} title={format(t.attach, { n: rate.fileMb })}>
          <Paperclip size={18} aria-hidden />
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
            const file = [...e.clipboardData.files].find((f) => IMAGE_TYPES.includes(f.type)) ?? e.clipboardData.files[0];
            if (!file) return;
            e.preventDefault();
            attach(file);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            } else if (e.key === "Escape" && reply) {
              e.preventDefault(); // or the help window would close
              setReply(null);
            }
          }}
        />
        <button type="submit" disabled={sending || (!text.trim() && !attached)} aria-label={t.send}>
          <Send size={18} aria-hidden /> <span className="hide-phone">{sending ? t.sending : t.send}</span>
        </button>
      </form>
      <div
        ref={attachMenu}
        popover="auto"
        className="quick-pop up chat-attach-menu"
        role="dialog"
        aria-labelledby={attachTitle}
        onClick={(e) => e.target === e.currentTarget && attachMenu.current?.hidePopover()}
      >
        <div className="quick-pop-panel">
          <p className="quick-pop-title" id={attachTitle}>{t.attachTitle}</p>
          <button type="button" className="quick-pop-row" onClick={() => pickFrom(galleryInput.current)}>
            <Picture size={20} aria-hidden /> {t.attachGallery}
          </button>
          <button type="button" className="quick-pop-row" onClick={() => pickFrom(cameraInput.current)}>
            <Camera size={20} aria-hidden /> {t.attachCamera}
          </button>
          <button type="button" className="quick-pop-row" onClick={() => pickFrom(fileInput.current)}>
            <FileText size={20} aria-hidden /> {t.attachFile}
          </button>
        </div>
      </div>
      <div className="chat-foot">
        {error ? <p className="error small" role="alert">{error}</p> : <p className="muted small hide-phone">{t.keys} {format(t.attachHint, { n: rate.fileMb })}</p>}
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
