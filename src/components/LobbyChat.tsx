"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ban, Copy, Flag, Info, MessagesSquare, MoreHorizontal, Reply, Send, Server, SmilePlus, Trash2, X } from "lucide-react";
import { format, type Messages } from "@/i18n/messages";
import { moderateLobby, reactToLobbyMessage, reportLobbyMessage, sendLobbyMessage, setChatNameAction, type ModAction } from "@/app/dashboard/chat/actions";
import type { LobbyError, LobbyMessage, LobbyState, ReportReason } from "@/lib/lobby";
import { dropMessages, mergeMessages, REACTIONS, updateMessages, type Reaction, type Reactions } from "@/lib/chatMessages";
import { completeTag, splitTags, typedTag } from "@/lib/lobbyTags";
import { EmojiBar, Quoted, ReactionChips, ReplyBar, SwipeMark } from "./ChatParts";
import CopyButton from "./CopyButton";
import { useSwipeReply } from "./useSwipeReply";

type Props = {
  t: Messages["lobby"];
  /** Loaded on the server (the full page); the help bubble loads it itself. */
  initial?: LobbyState;
  maxLength: number;
};

const POLL_MS = 5000;
const REASONS: ReportReason[] = ["rude", "spam", "personal", "other"];
const MUTE_HOURS = [1, 24, 168] as const;

/** Where a list starts in the middle: the first load brings at most this many (LOBBY_SHOWN). */
const FULL = 80;

/** The reactions once the viewer (`me`) puts `emoji` there, before the server confirms it. */
function withMine(list: Reactions, emoji: Reaction | null, me: string): Reactions {
  const others = list.map((r) => (r.mine ? { emoji: r.emoji, n: r.n - 1, by: r.by.filter((b) => b !== me) } : r));
  return REACTIONS.flatMap((e) => {
    const r = others.find((o) => o.emoji === e) ?? { emoji: e, n: 0, by: [] };
    if (e === emoji) return { ...r, n: r.n + 1, by: [...r.by, me], mine: true as const };
    return r.n > 0 ? r : [];
  });
}

/**
 * The players' chat: one room for everyone signed in. It polls for new
 * messages while visible, asks for a nickname before the first message, and
 * gives every message a report button (admins: delete and mute instead).
 * Typing "@" offers people to tag. A message is answered with its button or,
 * on a touch screen, by pulling it to the right; holding it there opens its
 * menu with the reactions.
 */
export default function LobbyChat({ t, initial, maxLength }: Props) {
  const router = useRouter();
  const [state, setState] = useState<LobbyState | null>(initial ?? null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const [server, setServer] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rules, setRules] = useState(false);
  const [menu, setMenu] = useState<{ id: string; kind: "react" | "report" | "mod" } | null>(null);
  const [reply, setReply] = useState<LobbyMessage | null>(null);
  /** The nickname being typed after "@", null while none is. */
  const [tag, setTag] = useState<string | null>(null);
  const [tagAt, setTagAt] = useState(0);
  const [found, setFound] = useState<string[]>([]);
  /** The quoted message just jumped to. */
  const [shown, setShown] = useState<string | null>(null);
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const messages = state?.messages ?? [];
  const cursor = state?.cursor;
  const admin = state?.me.admin ?? false;
  const open = !!state && (state.on || admin);
  const canWrite = open && !!state.me.name && !state.me.muted;

  // First load (the help bubble), and again on "Try again".
  useEffect(() => {
    if (state) return;
    let gone = false;
    setFailed(false);
    fetch("/api/lobby", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const s = (await res.json()) as LobbyState;
        if (!gone) setState(s);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const loaded = !!state;
  const poll = useCallback(async () => {
    if (!loaded) return;
    try {
      const res = await fetch(`/api/lobby?since=${encodeURIComponent(cursor ?? new Date(0).toISOString())}`, { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as LobbyState;
      const gone = new Set(next.deleted ?? []);
      setState((s) =>
        s && {
          ...s,
          on: next.on,
          me: next.me,
          online: next.online,
          cursor: next.cursor,
          messages: dropMessages(updateMessages(s.messages, next.messages, FULL), gone).slice(-200),
        },
      );
      setReply((m) => (m && gone.has(m.id) ? null : m));
    } catch {
      // Offline for a moment; the next poll catches up.
    }
  }, [loaded, cursor]);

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
  }, [state?.messages, state?.me.name, reply, menu]);

  // A menu opened on a message at the edge of the log is brought into view.
  useEffect(() => {
    if (menu) log.current?.querySelector(".chat-menu")?.scrollIntoView({ block: "nearest" });
  }, [menu]);

  // "@": people from the messages on screen first, then others who wrote before.
  const near = [...new Set(messages.filter((m) => !m.own && m.author !== "?").map((m) => m.author).reverse())];
  const typed = tag?.toLowerCase() ?? "";
  const people = tag === null ? [] : [...new Set([...near, ...found])].filter((n) => n.toLowerCase().startsWith(typed)).slice(0, 6);
  const picked = Math.min(tagAt, people.length - 1);
  useEffect(() => {
    if (!typed) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/lobby/people?q=${encodeURIComponent(typed)}`, { cache: "no-store", signal: stop.signal })
        .then(async (res) => res.ok && setFound(((await res.json()) as { names: string[] }).names))
        .catch(() => {}); // the people on screen are still offered
    }, 200);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [typed]);

  /** Follows the cursor: is a nickname being typed after "@"? */
  function watchTag(el: HTMLTextAreaElement) {
    const next = el.selectionStart === el.selectionEnd ? typedTag(el.value, el.selectionStart) : null;
    if (next !== tag) setTagAt(0);
    setTag(next);
  }

  function pickPerson(name: string) {
    const el = input.current;
    if (!el) return;
    const done = completeTag(text, el.selectionStart, name);
    if (done.text.length > maxLength) return setTag(null);
    setText(done.text);
    setTag(null);
    // Once the new text is in the box.
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(done.caret, done.caret);
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (people.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        return setTagAt((picked + (e.key === "ArrowDown" ? 1 : people.length - 1)) % people.length);
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        return pickPerson(people[picked]);
      }
    }
    if (e.key === "Escape" && (people.length || reply)) {
      e.preventDefault(); // or the help window would close
      if (people.length) setTag(null);
      else setReply(null);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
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

  const gestures = useSwipeReply({
    onReply: canWrite ? answer : undefined,
    onHold: (id) => setMenu({ id, kind: "react" }),
  });

  async function react(m: LobbyMessage, emoji: Reaction) {
    setMenu(null);
    const before = m.reactions ?? [];
    const next = before.some((r) => r.mine && r.emoji === emoji) ? null : emoji;
    const put = (reactions: Reactions) =>
      setState((s) => s && { ...s, messages: s.messages.map((x) => (x.id === m.id ? { ...x, reactions } : x)) });
    put(withMine(before, next, state?.me.name ?? ""));
    try {
      const r = await reactToLobbyMessage(m.id, next);
      if (r.ok) return put(r.reactions);
      put(before);
      if (r.error !== "gone") setNote({ id: m.id, text: errorText(r.error) });
      void poll();
    } catch {
      put(before);
      setNote({ id: m.id, text: t.errors.failed });
    }
  }

  async function copy(m: LobbyMessage) {
    setMenu(null);
    try {
      await navigator.clipboard.writeText(m.body);
      setNote({ id: m.id, text: t.copied });
    } catch {
      // The browser refused; nothing to say.
    }
  }

  function showQuoted(id: string) {
    const el = log.current?.querySelector(`[data-msg="${id}"]`);
    if (!el) return;
    stick.current = false;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    setShown(id);
  }

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(null), 1600);
    return () => clearTimeout(timer);
  }, [shown]);

  function errorText(e: LobbyError | "reportTooMany") {
    if (e === "signedOut") {
      router.push("/login");
      return t.errors.signedOut;
    }
    return format(t.errors[e] ?? t.errors.failed, { n: maxLength });
  }

  async function send() {
    if (sending || !state) return;
    const body = text.trim();
    if (!body && !server) return;
    setSending(true);
    setError(null);
    try {
      const result = await sendLobbyMessage(body, server ?? undefined, reply?.id);
      if (result.ok) {
        stick.current = true;
        setState((s) => s && { ...s, messages: mergeMessages(s.messages, [result.message]) });
        setText("");
        setServer(null);
        setReply(null);
        setTag(null);
      } else {
        setError(errorText(result.error));
        if (result.error === "replyGone") setReply(null);
        if (result.error === "muted" || result.error === "off" || result.error === "noName") void poll();
      }
    } catch {
      setError(t.errors.failed);
    } finally {
      setSending(false);
      input.current?.focus();
    }
  }

  async function report(m: LobbyMessage, reason: ReportReason) {
    setMenu(null);
    try {
      const r = await reportLobbyMessage(m.id, reason);
      setNote({ id: m.id, text: r.ok ? t.reported : r.error === "tooMany" ? t.errors.reportTooMany : t.errors.failed });
    } catch {
      setNote({ id: m.id, text: t.errors.failed });
    }
  }

  async function moderate(m: LobbyMessage, action: ModAction, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setMenu(null);
    try {
      const r = await moderateLobby(action);
      if (!r.ok) return setNote({ id: m.id, text: t.mod.failed });
      if (action.kind === "delete") setState((s) => s && { ...s, messages: dropMessages(s.messages, new Set([m.id])) });
      else if (action.kind === "removeAll") setState((s) => s && { ...s, messages: dropMessages(s.messages, new Set(s.messages.filter((x) => x.uid === m.uid).map((x) => x.id))) });
      else setNote({ id: m.id, text: t.mod.done });
    } catch {
      setNote({ id: m.id, text: t.mod.failed });
    }
  }

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 3000);
    return () => clearTimeout(timer);
  }, [note]);

  if (!state) {
    return (
      <div className="help-guest">
        {failed ? (
          <>
            <p className="error small" role="alert">{t.failed}</p>
            <button type="button" className="secondary small" onClick={() => setAttempt((n) => n + 1)}>{t.retry}</button>
          </>
        ) : (
          <p className="muted small">{t.loading}</p>
        )}
      </div>
    );
  }

  const { me } = state;
  const shared = server ? state.servers?.find((s) => s.id === server) : null;

  return (
    <section className="card chat lobby">
      <div className="lobby-bar">
        <span className="muted small tabular">
          <span className="dot online" aria-hidden /> {format(t.online, { n: Math.max(state.online, 1) })}
        </span>
        {me.name && !me.muted && (
          <button
            type="button"
            className="lobby-icon lobby-me"
            title={t.changeName}
            onClick={() => setState((s) => s && { ...s, me: { ...s.me, name: null } })}
          >
            <span className="small">{format(t.yourName, { name: me.name })}</span>
          </button>
        )}
        <button type="button" className="lobby-icon" aria-expanded={rules} onClick={() => setRules((r) => !r)}>
          <Info size={16} aria-hidden /> <span className="small">{t.rulesButton}</span>
        </button>
      </div>
      {rules && (
        <div className="lobby-rules small" role="note">
          <p>{t.rules}</p>
          <Link href="/regulamin#czat-graczy">{t.rulesMore}</Link>
        </div>
      )}
      {!state.on && <p className={`notice ${admin ? "warn" : ""} lobby-off small`}>{admin ? t.offAdmin : t.off}</p>}
      {open && (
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
              <span className="chat-empty-icon"><MessagesSquare size={28} aria-hidden /></span>
              <strong>{t.emptyTitle}</strong>
              <p className="muted small">{t.emptyHint}</p>
              {me.name && !me.muted && (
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
                const prev = messages[i - 1];
                const first = !prev || !!m.reply || prev.author !== m.author || new Date(m.at).getTime() - new Date(prev.at).getTime() > 5 * 60_000;
                const opened = menu?.id === m.id ? menu.kind : null;
                const quoted = m.reply && messages.some((x) => x.id === m.reply!.id);
                return (
                  <li
                    key={m.id}
                    data-msg={m.id}
                    className={`chat-msg lobby-msg${m.own ? " own" : ""}${m.admin ? " staff" : ""}${first ? " first" : ""}${m.forMe ? " for-me" : ""}${shown === m.id ? " shown" : ""}`}
                  >
                    <SwipeMark />
                    {first && (
                      <span className="chat-author">
                        {m.admin && <span className="lobby-owner">{t.adminBadge}</span>}
                        {m.own && !m.admin ? t.you : m.author}
                      </span>
                    )}
                    <div className="chat-row">
                      <div className="chat-bubble">
                        {m.reply && (
                          <Quoted
                            author={m.reply.own ? t.you : m.reply.author}
                            text={m.reply.text}
                            gone={m.reply.gone && t.replyRemoved}
                            title={t.replyShow}
                            onShow={quoted ? () => showQuoted(m.reply!.id) : undefined}
                          />
                        )}
                        {m.body && (
                          <p>
                            {m.tags
                              ? splitTags(m.body, m.tags).map((part, n) =>
                                  part.tag ? <span key={n} className="lobby-tag">{part.text}</span> : part.text,
                                )
                              : m.body}
                          </p>
                        )}
                        {m.server && (
                          <div className="lobby-server">
                            <span className="lobby-server-icon" aria-hidden><Server size={18} /></span>
                            <span className="lobby-server-text">
                              <strong className="break">{m.server.name}</strong>
                              <code className="break">{m.server.address}</code>
                            </span>
                            <CopyButton text={m.server.address} label={t.copyAddress} copiedLabel={t.copied} />
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`chat-act${canWrite ? "" : " chat-touch"}`}
                        aria-label={canWrite ? t.react : t.more}
                        title={canWrite ? t.react : t.more}
                        aria-expanded={opened === "react"}
                        onClick={() => setMenu(opened ? null : { id: m.id, kind: "react" })}
                      >
                        {canWrite ? <SmilePlus size={17} aria-hidden /> : <MoreHorizontal size={16} aria-hidden />}
                      </button>
                      {canWrite && (
                        <button type="button" className="chat-act chat-mouse" aria-label={t.reply} title={t.reply} onClick={() => answer(m.id)}>
                          <Reply size={17} aria-hidden />
                        </button>
                      )}
                      {!m.own && !admin && (
                        <button
                          type="button"
                          className="chat-act chat-mouse"
                          aria-label={t.report}
                          title={t.report}
                          aria-expanded={opened === "report"}
                          onClick={() => setMenu(opened === "report" ? null : { id: m.id, kind: "report" })}
                        >
                          <Flag size={15} aria-hidden />
                        </button>
                      )}
                      {admin && !m.own && (
                        <button
                          type="button"
                          className="chat-act chat-mouse"
                          aria-label={t.more}
                          title={t.more}
                          aria-expanded={opened === "mod"}
                          onClick={() => setMenu(opened === "mod" ? null : { id: m.id, kind: "mod" })}
                        >
                          <MoreHorizontal size={16} aria-hidden />
                        </button>
                      )}
                      {admin && m.own && (
                        <button type="button" className="chat-act chat-mouse" aria-label={t.mod.delete} title={t.mod.delete} onClick={() => void moderate(m, { kind: "delete", messageId: m.id })}>
                          <Trash2 size={15} aria-hidden />
                        </button>
                      )}
                    </div>
                    <ReactionChips reactions={m.reactions} disabled={!canWrite} onPick={(e) => void react(m, e)} />
                    {opened === "react" && (
                      <div className="chat-menu" role="group" aria-label={canWrite ? t.react : t.more}>
                        {canWrite && <EmojiBar mine={m.reactions?.find((r) => r.mine)?.emoji} onPick={(e) => void react(m, e)} />}
                        {/* With a mouse these are buttons next to the message. */}
                        <div className="chat-menu-more">
                          {canWrite && (
                            <button type="button" className="chip" onClick={() => answer(m.id)}><Reply size={14} aria-hidden /> {t.reply}</button>
                          )}
                          {m.body && (
                            <button type="button" className="chip" onClick={() => void copy(m)}><Copy size={14} aria-hidden /> {t.copy}</button>
                          )}
                          {!m.own && !admin && (
                            <button type="button" className="chip" onClick={() => setMenu({ id: m.id, kind: "report" })}><Flag size={14} aria-hidden /> {t.report}</button>
                          )}
                          {admin && !m.own && (
                            <button type="button" className="chip" onClick={() => setMenu({ id: m.id, kind: "mod" })}><MoreHorizontal size={14} aria-hidden /> {t.more}</button>
                          )}
                          {admin && m.own && (
                            <button type="button" className="chip bad" onClick={() => void moderate(m, { kind: "delete", messageId: m.id })}><Trash2 size={14} aria-hidden /> {t.mod.delete}</button>
                          )}
                        </div>
                      </div>
                    )}
                    {opened === "report" && (
                      <div className="chat-menu" role="group" aria-label={t.reportTitle}>
                        <span className="small muted">{t.reportTitle}</span>
                        {REASONS.map((r) => (
                          <button key={r} type="button" className="chip" onClick={() => void report(m, r)}>{t.reasons[r]}</button>
                        ))}
                        <button type="button" className="chip lobby-cancel" onClick={() => setMenu(null)}>{t.cancel}</button>
                      </div>
                    )}
                    {opened === "mod" && m.uid && (
                      <div className="chat-menu" role="group" aria-label={t.more}>
                        <button type="button" className="chip bad" onClick={() => void moderate(m, { kind: "delete", messageId: m.id })}>
                          <Trash2 size={14} aria-hidden /> {t.mod.delete}
                        </button>
                        <span className="small muted"><Ban size={13} aria-hidden /> {t.mod.mute}:</span>
                        {MUTE_HOURS.map((h) => (
                          <button key={h} type="button" className="chip" onClick={() => void moderate(m, { kind: "mute", userId: m.uid!, hours: h })}>
                            {t.mod.hours[String(h) as "1" | "24" | "168"]}
                          </button>
                        ))}
                        <button type="button" className="chip" onClick={() => void moderate(m, { kind: "mute", userId: m.uid!, hours: null })}>{t.mod.forever}</button>
                        <button type="button" className="chip" onClick={() => void moderate(m, { kind: "resetName", userId: m.uid! })}>{t.mod.resetName}</button>
                        <button type="button" className="chip bad" onClick={() => void moderate(m, { kind: "removeAll", userId: m.uid! }, t.mod.removeAllConfirm)}>{t.mod.removeAll}</button>
                      </div>
                    )}
                    {note?.id === m.id ? (
                      <span className="chat-time lobby-note" role="status">{note.text}</span>
                    ) : (
                      first || i === messages.length - 1 || messages[i + 1]?.author !== m.author ? <span className="chat-time">{m.time}</span> : null
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}

      {open &&
        (!me.name ? (
          <NamePicker t={t} onPicked={(name) => setState((s) => s && { ...s, me: { ...s.me, name } })} errorText={errorText} />
        ) : me.muted ? (
          <p className="notice warn lobby-muted small">{me.muted === "forever" ? t.mutedForever : format(t.muted, { until: me.muted })}</p>
        ) : (
          <>
            {picking && (
              <div className="lobby-pick" role="group" aria-label={t.shareTitle}>
                <div className="lobby-pick-head">
                  <strong className="small">{t.shareTitle}</strong>
                  <button type="button" className="lobby-icon" aria-label={t.cancel} title={t.cancel} onClick={() => setPicking(false)}>
                    <X size={16} aria-hidden />
                  </button>
                </div>
                <p className="muted small">{t.shareHint}</p>
                {state.servers?.length ? (
                  <div className="lobby-pick-list">
                    {state.servers.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        className="secondary lobby-pick-item"
                        onClick={() => {
                          setServer(s.id);
                          setPicking(false);
                          input.current?.focus();
                        }}
                      >
                        <strong className="break">{s.name}</strong>
                        <code className="break small">{s.address}</code>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="small">{t.noServers} <Link href="/dashboard/new">→</Link></p>
                )}
              </div>
            )}
            {shared && (
              <div className="chat-attachment">
                <span className="lobby-server-icon" aria-hidden><Server size={18} /></span>
                <span className="small break">
                  <strong>{shared.name}</strong> · <code>{shared.address}</code>
                </span>
                <button type="button" className="secondary chat-attachment-remove" onClick={() => setServer(null)} aria-label={t.removeServer} title={t.removeServer}>
                  <X size={16} aria-hidden />
                </button>
              </div>
            )}
            <div className="lobby-compose">
              {people.length > 0 && (
                <div className="lobby-people" id="lobby-people" role="listbox" aria-label={t.people}>
                  {people.map((name, i) => (
                    <button
                      key={name}
                      id={`lobby-person-${i}`}
                      type="button"
                      role="option"
                      aria-selected={i === picked}
                      tabIndex={-1}
                      // The box keeps the focus, and a phone its keyboard.
                      onPointerDown={(e) => e.preventDefault()}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pickPerson(name)}
                    >
                      @{name}
                    </button>
                  ))}
                </div>
              )}
              {reply && (
                <ReplyBar
                  label={reply.own ? t.replyToMe : format(t.replyTo, { name: reply.author })}
                  text={reply.body || reply.server?.name || ""}
                  cancel={t.replyCancel}
                  onCancel={() => { setReply(null); input.current?.focus(); }}
                />
              )}
              <form
                className="chat-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                <button
                  type="button"
                  className="secondary chat-attach"
                  aria-label={t.shareServer}
                  title={t.shareServer}
                  aria-expanded={picking}
                  onClick={() => setPicking((p) => !p)}
                >
                  <Server size={18} aria-hidden />
                </button>
                <textarea
                  ref={input}
                  name="message"
                  value={text}
                  rows={1}
                  maxLength={maxLength}
                  placeholder={t.placeholder}
                  aria-label={t.placeholder}
                  aria-invalid={error ? true : undefined}
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={people.length > 0}
                  aria-controls="lobby-people"
                  aria-activedescendant={people.length ? `lobby-person-${picked}` : undefined}
                  onChange={(e) => {
                    setText(e.target.value);
                    watchTag(e.target);
                    if (error) setError(null);
                  }}
                  onSelect={(e) => watchTag(e.currentTarget)}
                  onBlur={() => setTag(null)}
                  onKeyDown={onKeyDown}
                />
                <button type="submit" disabled={sending || (!text.trim() && !server)} aria-label={t.send}>
                  <Send size={18} aria-hidden /> <span className="hide-phone">{sending ? t.sending : t.send}</span>
                </button>
              </form>
            </div>
            <div className="chat-foot">
              {error ? <p className="error small" role="alert">{error}</p> : <span />}
              {text.length > maxLength - 100 && <span className="muted small tabular">{text.length}/{maxLength}</span>}
            </div>
          </>
        ))}
    </section>
  );
}

/** Asks for a nickname before the first message; reading needs none. */
function NamePicker({ t, onPicked, errorText }: { t: Messages["lobby"]; onPicked: (name: string) => void; errorText: (e: LobbyError) => string }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="lobby-name"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
          const r = await setChatNameAction(name);
          if (r.ok) onPicked(r.name);
          else setError(errorText(r.error));
        } catch {
          setError(t.errors.failed);
        } finally {
          setBusy(false);
        }
      }}
    >
      <strong>{t.pickTitle}</strong>
      <p className="muted small">{t.pickHint}</p>
      <div className="lobby-name-row">
        <input
          name="chatName"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t.pickPlaceholder}
          aria-label={t.pickTitle}
          aria-invalid={error ? true : undefined}
          autoComplete="off"
          maxLength={16}
          minLength={3}
          required
        />
        <button type="submit" disabled={busy || name.trim().length < 3}>{t.pickButton}</button>
      </div>
      {error ? <p className="error small" role="alert">{error}</p> : <p className="muted small">{t.pickRules}</p>}
    </form>
  );
}
