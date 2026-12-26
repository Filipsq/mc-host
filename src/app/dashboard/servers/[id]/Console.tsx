"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ClipboardCopy, FileSearch, Send, Wand2 } from "lucide-react";
import CommandBuilder from "@/components/CommandBuilder";
import { giveVersionFor } from "@/lib/tools/commands";
import PanelTitle from "./PanelTitle";
import { sendCommandAction } from "../actions";
import { sendConsoleToAdmin } from "@/app/dashboard/support/actions";
import { copyText } from "@/lib/copyText";
import type { LiveState } from "@/lib/servers";
import type { Messages } from "@/i18n/messages";
import { PLAYER_COMMANDS, WORLD_COMMANDS, cleanNick, type ConsoleGame } from "./quickCommands";
import { hintFor, isErrorLine, missingMods, type HintId } from "./consoleHints";

const MAX_LINES = 500;
// Colour codes some plugins print (often without the escape character), which a browser shows as "[0;39m".
const ANSI = /\u001b?\[[0-9;]*m/g;
const plain = (line: string) => line.replace(ANSI, "");

/**
 * The server's console. `game: null` is a game without quick commands (Hytale);
 * `input: false` one that takes no commands at all (Valheim). `note` explains it above the log.
 */
export default function Console({
  id,
  game,
  live,
  t,
  input = true,
  note,
  mcVersion,
}: {
  id: string;
  game: ConsoleGame | null;
  live: LiveState;
  t: Messages["server"];
  input?: boolean;
  note?: string;
  /** The server's Minecraft version, for the command builder's /give format. */
  mcVersion?: string;
}) {
  // `from` counts the lines already dropped at the top, so each line keeps its key.
  const [log, setLog] = useState<{ from: number; lines: string[] }>({ from: 0, lines: [] });
  const lines = log.lines;
  const add = (...more: string[]) =>
    setLog((prev) => {
      const all = [...prev.lines, ...more];
      const over = Math.max(0, all.length - MAX_LINES);
      return { from: prev.from + over, lines: all.slice(over) };
    });
  const [command, setCommand] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const [nick, setNick] = useState("");
  const [message, setMessage] = useState("");
  const logRef = useRef<HTMLPreElement>(null);
  // What the copy and send buttons last did, shown under them.
  const [shared, setShared] = useState<{ text: string; ok: boolean; chat?: boolean }>();
  const [sharing, setSharing] = useState(false);
  // "Are you sure?" before the console goes to the admin.
  const confirmRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const source = new EventSource(`/api/servers/${id}/console`);
    source.onmessage = (e) => {
      add(plain(JSON.parse(e.data) as string));
    };
    // Each reconnect replays the last 200 lines, so start fresh instead of duplicating them.
    source.onopen = () => setLog({ from: 0, lines: [] });
    return () => source.close();
  }, [id]);

  // Follows new lines only while the end is in sight, so reading older ones isn't interrupted.
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    const el = logRef.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [lines, follow]);

  // Sends one line to the server and shows its answer; true when it went through.
  async function run(line: string) {
    setSending(true);
    setError(undefined);
    const res = await sendCommandAction(id, line).catch(() => ({ error: "noAnswer" as const, output: undefined }));
    setSending(false);
    if (res.error) {
      setError(t.errors[res.error]);
      return false;
    }
    setFollow(true);
    if (res.output) add(`> ${line}`, plain(res.output));
    return true;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!command.trim()) return;
    if (await run(command)) setCommand("");
  }

  async function say(e: React.FormEvent) {
    e.preventDefault();
    const text = message.replace(/[\r\n]/g, " ").trim();
    if (!text) return;
    if (await run(`say ${text}`)) setMessage("");
  }

  // "Copy the whole console", and with `send` also into the chat with the admin.
  async function share(send: boolean) {
    const all = lines.join("\n").trim();
    if (!all) return setShared({ text: t.consoleNothing, ok: false });
    const copied = await copyText(all);
    if (!send) {
      return setShared(copied ? { text: t.consoleCopied.replace("{n}", String(lines.length)), ok: true } : { text: t.consoleCopyFailed, ok: false });
    }
    setSharing(true);
    try {
      const res = await sendConsoleToAdmin(id, all);
      setShared(res.ok ? { text: t.consoleSent, ok: true, chat: true } : { text: t.consoleSendFailed, ok: false });
    } catch {
      setShared({ text: t.consoleSendFailed, ok: false });
    } finally {
      setSharing(false);
    }
  }

  const q = t.quick;
  const player = cleanNick(nick);
  // Known problems in the log, newest first, each explained once above the console.
  const hints = useMemo(() => {
    const found: HintId[] = [];
    for (let i = lines.length - 1; i >= 0; i--) {
      const h = hintFor(lines[i]);
      if (h && !found.includes(h)) found.push(h);
    }
    // Named missing mods say all the general hint would.
    return found.includes("missingMod") ? found.filter((h) => h !== "missingDependency") : found;
  }, [lines]);
  const missing = useMemo(() => missingMods(lines).map((m) => `„${m}”`).join(", "), [lines]);

  return (
    <section className="stack">
      <PanelTitle page="console">{t.console}</PanelTitle>
      {note && <p className="notice">{note}</p>}
      {live === "crashed" && lines.length > 0 && hints.length === 0 && (
        <p className="notice warn">
          <strong>{t.crash.unknownTitle}</strong>
          <br />
          {t.crash.unknownFix}
        </p>
      )}
      {hints.length > 0 && (
        <div className="stack console-hints" role="status">
          <strong>{t.hints.title}</strong>
          {hints.map((h) => (
            <p key={h} className="notice warn">
              <strong>{t.hints.list[h].title.replace("{mods}", missing)}</strong>
              <br />
              {t.hints.list[h].fix.replace("{mods}", missing)}
            </p>
          ))}
        </div>
      )}
      <div className="console-layout">
        <div className="stack console-main">
          <div className="console-frame">
            <div className="console-bar" aria-hidden>
              <i /><i /><i /><span>latest.log</span>
            </div>
            <div className="console-body">
              <pre
                ref={logRef}
                className="console"
                aria-live="polite"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
                }}
              >
                {lines.length
                  ? lines.map((line, i) => (
                      <span key={log.from + i} className={hintFor(line) ? "console-hint" : isErrorLine(line) ? "console-error" : undefined}>
                        {line}
                        {"\n"}
                      </span>
                    ))
                  : live === "unknown" ? t.consoleDown : t.consoleEmpty}
              </pre>
              {!follow && (
                <button type="button" className="small console-latest" onClick={() => setFollow(true)}>
                  <ArrowDown size={15} aria-hidden /> {t.consoleLatest}
                </button>
              )}
            </div>
          </div>
          {input && (
            <form onSubmit={submit} className="row command">
              <input
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={t.commandPlaceholder}
                aria-label={t.commandPlaceholder}
                maxLength={500}
              />
              <button type="submit" disabled={sending}>{t.send}</button>
            </form>
          )}
          {error && <p className="error">{error}</p>}
          <div className="row console-share">
            <button type="button" className="secondary small" onClick={() => void share(false)}>
              <ClipboardCopy size={16} aria-hidden /> {t.consoleCopy}
            </button>
            <button type="button" className="secondary small" disabled={sharing} onClick={() => confirmRef.current?.showModal()}>
              <Send size={16} aria-hidden /> {sharing ? t.consoleSending : t.consoleSend}
            </button>
            {game === "java" && (
              <Link className="button secondary small" href={`/narzedzia/analiza-logow?serwer=${id}`}>
                <FileSearch size={16} aria-hidden /> {t.checkWholeLog}
              </Link>
            )}
            {shared && (
              <span className={`small ${shared.ok ? "muted" : "error"}`} role="status">
                {shared.text}
                {shared.chat && (
                  <>
                    {" "}
                    <Link href="/dashboard/support">{t.consoleOpenChat}</Link>
                  </>
                )}
              </span>
            )}
          </div>
          <dialog
            ref={confirmRef}
            className="confirm-dialog"
            aria-labelledby="console-send-title"
            onClick={(e) => {
              // A click on the dimmed background outside the box cancels.
              if (e.target === e.currentTarget) e.currentTarget.close();
            }}
          >
            <form method="dialog" className="stack">
              <h3 id="console-send-title">{t.consoleSendConfirm.title}</h3>
              <p>{t.consoleSendConfirm.text}</p>
              <div className="row confirm-actions">
                <button type="submit" value="no" className="secondary">{t.consoleSendConfirm.no}</button>
                <button
                  type="submit"
                  value="yes"
                  autoFocus
                  onClick={() => {
                    // The form closes the window; then send.
                    void share(true);
                  }}
                >
                  <Send size={16} aria-hidden /> {t.consoleSendConfirm.yes}
                </button>
              </div>
            </form>
          </dialog>
          {game === "java" && input && (
            <details className="card cmd-details">
              <summary>
                <Wand2 size={16} aria-hidden /> {t.commandBuilder}
              </summary>
              <CommandBuilder onSend={run} version={giveVersionFor(mcVersion)} />
            </details>
          )}
        </div>

        {game && input && (
          <aside className="card quick-commands" aria-label={q.title}>
            <h3>{q.title}</h3>
            <div className="quick-group">
              <span className="quick-label">{q.player}</span>
              <input
                value={nick}
                onChange={(e) => setNick(e.target.value)}
                placeholder={q.nick}
                aria-label={q.nick}
                maxLength={32}
                autoComplete="off"
                spellCheck={false}
              />
              {!player && <p className="muted small">{q.nickHint}</p>}
              <div className="quick-buttons">
                {PLAYER_COMMANDS[game].map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    className="secondary small"
                    disabled={sending || !player}
                    title={player ? c.command(player) : undefined}
                    onClick={() => run(c.command(player))}
                  >
                    {q[c.label]}
                  </button>
                ))}
              </div>
            </div>
            <div className="quick-group">
              <span className="quick-label">{q.world}</span>
              <div className="quick-buttons">
                {WORLD_COMMANDS[game].map((c) => (
                  <button
                    key={c.label}
                    type="button"
                    className="secondary small"
                    disabled={sending}
                    title={c.command("")}
                    onClick={() => run(c.command(""))}
                  >
                    {q[c.label]}
                  </button>
                ))}
              </div>
            </div>
            <form onSubmit={say} className="quick-group">
              <span className="quick-label">{q.message}</span>
              <div className="row command">
                <input value={message} onChange={(e) => setMessage(e.target.value)} aria-label={q.message} maxLength={200} />
                <button type="submit" className="small" disabled={sending || !message.trim()}>{q.say}</button>
              </div>
            </form>
          </aside>
        )}
      </div>
    </section>
  );
}
