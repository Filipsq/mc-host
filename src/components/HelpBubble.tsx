"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Maximize2, MessageCircle, MessagesSquare, X } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import type { ChatRate, ChatState } from "@/lib/support";
import SupportChat from "./SupportChat";
import LobbyChat from "./LobbyChat";
import { useSheetDrag } from "./useSheetDrag";
import { HELP_OPEN_EVENT, type HelpOpenDetail } from "./helpOpen";

type Props = {
  t: Messages["support"];
  /** The players' chat, a tab next to the admin chat (left out while it's switched off). */
  lobby?: { t: Messages["lobby"]; maxLength: number };
  signedIn: boolean;
  admin: boolean;
  /** Whether an admin was on the site when the page was rendered; kept up to date by polling. */
  adminOnline: boolean;
  maxLength: number;
  rate: ChatRate;
};

const CHECK_MS = 30_000;
/** Late enough that the visitor has read the page first, so the note doesn't cover what they came for. */
const TIP_DELAY_MS = 20_000;
/** The note tidies itself away; the round button stays. */
const TIP_SHOW_MS = 12_000;
/** The chat loads this long after the page, so it doesn't compete with the page's own requests. */
const PRELOAD_DELAY_MS = 1000;
/** Shown once per browser (kept in localStorage), so it greets a visitor once and never nags again. */
const TIP_KEY = "help-tip-shown";
/** Set when a signed-out visitor goes to log in from the bubble, so the chat opens once they are back. */
const OPEN_KEY = "help-open-after-login";
/** The sleeping Steve ("admin offline") shows once per browser session, briefly; after that a grey dot on the button says it. */
const SLEEP_KEY = "help-sleep-shown";
const SLEEP_SHOW_MS = 6_000;
/** Which tab the window last showed, for this browser session. */
const TAB_KEY = "help-tab";

function storage(fn: (s: Storage) => string | null | void, kind: "session" | "local" = "session") {
  try {
    return fn(kind === "local" ? window.localStorage : window.sessionStorage);
  } catch {
    return null; // Private mode or blocked storage: the bubble still works, the tip just shows again.
  }
}

/**
 * The round help button in the bottom right corner of every page. It opens the
 * chat with the admins in a small window (for visitors, a prompt to log in),
 * shows the number of unread replies, and greets new visitors with a short note
 * saying it is a chat with an admin. Admins are taken to their chat list.
 */
export default function HelpBubble({ t, lobby, signedIn, admin, adminOnline, maxLength, rate }: Props) {
  const path = usePathname();
  const [count, setCount] = useState(0);
  /** Tags and answers in the players' chat since they last had it open. */
  const [tagged, setTagged] = useState(0);
  const [online, setOnline] = useState(adminOnline);
  const [open, setOpen] = useState(false);
  const [tip, setTip] = useState(false);
  const [sleepNote, setSleepNote] = useState(false);
  const [chat, setChat] = useState<ChatState | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [openedUnread, setOpenedUnread] = useState(false);
  const [tab, setTabState] = useState<"help" | "lobby">("help");
  /** A message written ahead for the user (e.g. by the paysafecard button), put in the chat's box. */
  const [draft, setDraft] = useState<string | undefined>();
  const onLobby = tab === "lobby" && !!lobby;
  useEffect(() => {
    if (storage((s) => s.getItem(TAB_KEY)) === "lobby") setTabState("lobby");
  }, []);
  const setTab = (next: "help" | "lobby") => {
    setTabState(next);
    storage((s) => s.setItem(TAB_KEY, next));
  };
  const loading = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLElement>(null);
  // The full chat page and the admin panel have their own chat.
  const hidden = path.startsWith("/dashboard/support") || path.startsWith("/dashboard/chat") || path.startsWith("/admin");

  const check = useCallback(async () => {
    if (!admin) {
      fetch("/api/support/online", { cache: "no-store" })
        .then(async (res) => res.ok && setOnline(((await res.json()) as { online: boolean }).online))
        .catch(() => {});
    }
    // Admins poll this too, which is what tells visitors an admin is online.
    if (!signedIn) return;
    try {
      const res = await fetch("/api/support", { cache: "no-store" });
      if (!res.ok) return;
      const n = (await res.json()) as { count: number; lobby?: number };
      setCount(n.count);
      setTagged(n.lobby ?? 0);
    } catch {
      // Keep the last counts.
    }
  }, [signedIn, admin]);

  useEffect(() => {
    void check();
  }, [check, path]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void check();
    };
    const timer = setInterval(tick, CHECK_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("support-read", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("support-read", tick);
    };
  }, [check]);

  // Greet a visitor once per browser, a while after the page loads and never on
  // a server's panel, where it would sit on top of the console and charts.
  const panelPage = path.startsWith("/dashboard/servers/");
  useEffect(() => {
    if (admin || hidden || panelPage || storage((s) => s.getItem(TIP_KEY), "local")) return;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      setTip(true);
      storage((s) => s.setItem(TIP_KEY, "1"), "local");
      hide = setTimeout(() => setTip(false), TIP_SHOW_MS);
    }, TIP_DELAY_MS);
    return () => {
      clearTimeout(timer);
      clearTimeout(hide);
    };
  }, [admin, hidden, panelPage]);

  // "Admin offline" with the sleeping Steve: once per session for a few seconds,
  // so it never sits over the page's text on a phone.
  useEffect(() => {
    if (online || admin || hidden || storage((s) => s.getItem(SLEEP_KEY))) return;
    setSleepNote(true);
    const timer = setTimeout(() => {
      setSleepNote(false);
      storage((s) => s.setItem(SLEEP_KEY, "1"));
    }, SLEEP_SHOW_MS);
    return () => clearTimeout(timer);
  }, [online, admin, hidden]);

  // Another part of the page asks for the admin chat (HELP_OPEN_EVENT): open it on
  // that tab with the message typed in. Where the bubble is hidden, or for admins,
  // the caller goes to the chat page instead.
  useEffect(() => {
    if (admin || hidden) return;
    const onOpen = (e: Event) => {
      e.preventDefault();
      const text = (e as CustomEvent<HelpOpenDetail>).detail?.text;
      if (text) setDraft(text);
      setTabState("help");
      setOpen(true);
    };
    window.addEventListener(HELP_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(HELP_OPEN_EVENT, onOpen);
  }, [admin, hidden]);

  // Back from logging in through the bubble: open the chat right away.
  useEffect(() => {
    if (signedIn && !admin && storage((s) => s.getItem(OPEN_KEY))) {
      storage((s) => s.removeItem(OPEN_KEY));
      setOpen(true);
    }
  }, [signedIn, admin]);

  // Load the conversation soon after the page loads, so the window opens at once:
  // on a busy machine the request can take a while. Opened before then (or that
  // load failed): load it now. Loading marks nothing read; the open chat's polls
  // do that, and keep it up to date from then on.
  useEffect(() => {
    if (!signedIn || admin || chat || loading.current) return;
    if (!open && (hidden || attempt > 0)) return;
    const early = !open;
    const timer = setTimeout(() => {
      loading.current = true;
      setFailed(false);
      fetch(`/api/support?since=${new Date(0).toISOString()}`, { cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) throw new Error(String(res.status));
          setChat((await res.json()) as ChatState);
        })
        // A failed early load tries again when the window opens.
        .catch(() => (early ? setAttempt((n) => n + 1) : setFailed(true)))
        .finally(() => {
          loading.current = false;
        });
    }, early ? PRELOAD_DELAY_MS : 0);
    return () => clearTimeout(timer);
  }, [open, signedIn, admin, hidden, chat, attempt]);

  // Whether there were unread replies when the window opened, which the chat then marks read.
  useEffect(() => {
    if (open) setOpenedUnread(count > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Opening the window shows the replies, so the badge clears.
  useEffect(() => {
    if (open && chat && !onLobby) setCount(0);
  }, [open, chat, onLobby]);

  useEffect(() => {
    if (open && onLobby && tagged) setTagged(0);
  }, [open, onLobby, tagged]);

  // New replies from the admin come first: the window opens on that tab, or on
  // the players' chat if someone tagged or answered them there.
  useEffect(() => {
    if (open && count > 0) setTabState("help");
    else if (open && tagged > 0) setTabState("lobby");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setTip(false);
    panel.current?.querySelector<HTMLElement>("textarea, a, button:not(.help-close)")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, chat]);

  // On a phone the open chat fills the screen; pulling its header down closes it.
  const closePanel = useCallback(() => setOpen(false), []);
  useSheetDrag(panel, head, closePanel, { active: open, when: "(max-width: 640px)" });

  if (hidden) return null;

  const inLobby = lobby ? tagged : 0;
  const total = count + inLobby;
  const badge = total > 0 && <span className="count-badge" aria-hidden>{total > 9 ? "9+" : total}</span>;
  const news = [
    count > 0 && (admin ? t.admin.waitingCount : t.unread).replace("{n}", String(count)),
    inLobby > 0 && lobby?.t.tagged.replace("{n}", String(inLobby)),
  ].filter(Boolean);
  const label = news.length ? `${t.bubble.open}: ${news.join(", ")}` : t.bubble.open;

  if (admin) {
    return (
      <div className="help">
        <Link className="help-fab" href="/admin/support" aria-label={label} title={t.admin.title}>
          <MessageCircle size={26} aria-hidden />
          {badge}
        </Link>
      </div>
    );
  }

  return (
    <div className={open ? "help open" : "help"}>
      {open && (
        <div className="help-panel" ref={panel} role="dialog" aria-modal="false" aria-labelledby="help-title">
          <header className="help-head" ref={head}>
            <span className="help-avatar" aria-hidden>{onLobby ? <MessagesSquare size={20} /> : <MessageCircle size={20} />}</span>
            <div className="help-head-text">
              <strong id="help-title">{onLobby ? lobby.t.title : t.title}</strong>
              {!onLobby && (
                <span className="muted small">
                  <span className={online ? "dot online" : "dot"} aria-hidden /> {online ? t.bubble.status : t.bubble.offlineStatus}
                </span>
              )}
              {onLobby && <span className="muted small">{lobby.t.subtitle}</span>}
            </div>
            {signedIn && (
              <Link className="help-icon" href={onLobby ? "/dashboard/chat" : "/dashboard/support"} aria-label={t.bubble.fullScreen} title={t.bubble.fullScreen} onClick={() => setOpen(false)}>
                <Maximize2 size={17} aria-hidden />
              </Link>
            )}
            <button type="button" className="help-icon help-close" aria-label={t.bubble.close} title={t.bubble.close} onClick={() => setOpen(false)}>
              <X size={20} aria-hidden />
            </button>
          </header>
          {lobby && (
            <div className="help-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={!onLobby} className={!onLobby ? "active" : undefined} onClick={() => setTab("help")}>
                <MessageCircle size={16} aria-hidden /> {lobby.t.helpTab}
                {count > 0 && <span className="count-badge" aria-hidden>{count > 9 ? "9+" : count}</span>}
              </button>
              <button type="button" role="tab" aria-selected={onLobby} className={onLobby ? "active" : undefined} onClick={() => setTab("lobby")}>
                <MessagesSquare size={16} aria-hidden /> {lobby.t.tab}
                {inLobby > 0 && <span className="count-badge" aria-hidden>{inLobby > 9 ? "9+" : inLobby}</span>}
              </button>
            </div>
          )}
          {onLobby ? (
            signedIn ? (
              <LobbyChat t={lobby.t} maxLength={lobby.maxLength} />
            ) : (
              <div className="help-guest">
                <span className="chat-empty-icon"><MessagesSquare size={28} aria-hidden /></span>
                <p>{lobby.t.guest}</p>
                <div className="help-guest-actions">
                  <Link className="button" href="/login" onClick={() => storage((s) => s.setItem(OPEN_KEY, "1"))}>{t.bubble.logIn}</Link>
                  <Link className="button secondary" href="/signup" onClick={() => storage((s) => s.setItem(OPEN_KEY, "1"))}>{t.bubble.signUp}</Link>
                </div>
              </div>
            )
          ) : !signedIn ? (
            <div className="help-guest">
              <span className="chat-empty-icon"><MessageCircle size={28} aria-hidden /></span>
              <p>{t.bubble.guest}</p>
              <div className="help-guest-actions">
                <Link className="button" href="/login" onClick={() => storage((s) => s.setItem(OPEN_KEY, "1"))}>{t.bubble.logIn}</Link>
                <Link className="button secondary" href="/signup" onClick={() => storage((s) => s.setItem(OPEN_KEY, "1"))}>{t.bubble.signUp}</Link>
              </div>
            </div>
          ) : chat ? (
            <SupportChat
              t={t}
              initial={chat}
              otherName={t.staff}
              maxLength={maxLength}
              rate={rate}
              hadUnread={openedUnread}
              draft={draft}
            />
          ) : (
            <div className="help-guest">
              {failed ? (
                <>
                  <p className="error small" role="alert">{t.bubble.failed}</p>
                  <button type="button" className="secondary small" onClick={() => setAttempt((n) => n + 1)}>{t.bubble.retry}</button>
                </>
              ) : (
                <p className="muted small">{t.bubble.loading}</p>
              )}
            </div>
          )}
        </div>
      )}
      {tip && !open && (
        <div className="help-tip" role="status">
          <button type="button" className="help-tip-body" onClick={() => setOpen(true)}>
            <strong>{t.bubble.tipTitle}</strong>
            <span>{t.bubble.tipText}</span>
          </button>
          <button type="button" className="help-tip-close" aria-label={t.bubble.dismiss} title={t.bubble.dismiss} onClick={() => setTip(false)}>
            <X size={14} aria-hidden />
          </button>
        </div>
      )}
      {!online && sleepNote && !open && !tip && (
        <button type="button" className="help-sleep" onClick={() => setOpen(true)} aria-label={`${t.bubble.offline}. ${t.bubble.open}`}>
          <span className="help-sleep-say">{t.bubble.offline}</span>
          <span className="help-sleep-steve">
            <SleepingSteve title={t.bubble.sleeping} />
            <span className="help-sleep-z" aria-hidden><i>z</i><i>z</i><i>Z</i></span>
          </span>
        </button>
      )}
      <button
        ref={button}
        type="button"
        className="help-fab"
        aria-label={open ? t.bubble.close : label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {open ? <X size={26} aria-hidden /> : <MessageCircle size={26} aria-hidden />}
        {!open && badge}
        {!open && !online && !admin && <span className="help-offline-dot" title={t.bubble.offline} aria-hidden />}
      </button>
    </div>
  );
}

/** Pixels of the sleeping head, a row per line: hair, skin, shade, closed eyes, nose, mouth. */
const STEVE = [
  "hhhhhhhh",
  "hhhhhhhh",
  "hssssssh",
  "ssssssss",
  "seessees",
  "sssnnsss",
  "ssmmmmss",
  "dssssssd",
];
const STEVE_COLORS: Record<string, string> = {
  h: "#3d2a19", s: "#c8996b", d: "#a97c52", e: "#4b3020", n: "#9c6b45", m: "#6e4430",
};

/** A blocky sleeping Steve, drawn here from squares in the site's pixel style. */
function SleepingSteve({ title }: { title: string }) {
  return (
    <svg viewBox="0 0 8 8" width="44" height="44" shapeRendering="crispEdges" role="img" aria-label={title}>
      {STEVE.flatMap((row, y) =>
        [...row].map((c, x) => <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={STEVE_COLORS[c]} />),
      )}
    </svg>
  );
}
