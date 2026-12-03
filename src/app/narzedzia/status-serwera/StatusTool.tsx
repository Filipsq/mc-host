"use client";

import { useEffect, useRef, useState } from "react";
import { Search, Wifi } from "lucide-react";
import type { StatusResult } from "@/lib/tools/mcStatus";
import { descriptionParts } from "@/lib/tools/statusText";
import type { Edition } from "@/lib/tools/serverAddress";

type Answer = StatusResult | { online: false; reason: "address" | "limit" | "network" };

const WHY: Record<string, string> = {
  address: "To nie wygląda na adres serwera. Wpisz np. play.mojserwer.pl albo 1.2.3.4:25565.",
  limit: "Za dużo sprawdzeń w krótkim czasie. Spróbuj za minutę.",
  network: "Nie udało się połączyć z naszą stroną. Sprawdź internet i spróbuj jeszcze raz.",
  dns: "Taki adres nie istnieje. Sprawdź, czy nie ma literówki, a jeśli to Twoja domena, czy rekord DNS jest ustawiony.",
  private: "To adres z sieci domowej albo lokalnej. Z internetu nikt na niego nie wejdzie.",
  offline: "Serwer nie odpowiada: jest wyłączony albo port jest zamknięty.",
  timeout: "Serwer nie odpowiedział w 5 sekund. Może być wyłączony, przeciążony albo za zaporą.",
  invalid: "Pod tym adresem coś działa, ale to nie jest serwer Minecraft.",
};

/** Rounds of the ping test: the first warms up the connection and is dropped. */
const PING_ROUNDS = 6;

function pingLabel(ms: number) {
  if (ms < 40) return { text: "Świetny", cls: "ok" };
  if (ms < 80) return { text: "Dobry", cls: "ok" };
  if (ms < 150) return { text: "Może trochę lagować", cls: "warn" };
  return { text: "Duże opóźnienie", cls: "bad" };
}

export default function StatusTool({ initialAddress, initialEdition }: { initialAddress: string; initialEdition: Edition }) {
  const [edition, setEdition] = useState<Edition>(initialEdition);
  const [address, setAddress] = useState(initialAddress);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [ping, setPing] = useState<number | null>(null);
  const [pinging, setPinging] = useState(false);
  const autoRan = useRef(false);

  const check = async (addr = address, ed = edition) => {
    if (!addr.trim()) return;
    setBusy(true);
    setAnswer(null);
    try {
      const res = await fetch(`/api/tools/status?${new URLSearchParams({ adres: addr, edycja: ed })}`, { cache: "no-store" });
      setAnswer((await res.json()) as Answer);
    } catch {
      setAnswer({ online: false, reason: "network" });
    } finally {
      setBusy(false);
    }
  };

  // Opened from the panel with the server's address: check right away.
  useEffect(() => {
    if (initialAddress && !autoRan.current) {
      autoRan.current = true;
      void check(initialAddress, initialEdition);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runPing = async () => {
    setPinging(true);
    setPing(null);
    const times: number[] = [];
    for (let i = 0; i < PING_ROUNDS; i++) {
      const start = performance.now();
      try {
        await fetch(`/api/tools/ping?${i}-${Date.now()}`, { cache: "no-store" });
      } catch {
        break;
      }
      if (i > 0) times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);
    setPing(times.length ? Math.round(times[Math.floor(times.length / 2)]) : null);
    setPinging(false);
  };

  const sleeping = answer?.online && /sleeping|śpi/i.test(answer.version + JSON.stringify(answer.description));

  return (
    <div className="stack tool">
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          void check();
        }}
      >
        <div className="row" role="group" aria-label="Wersja gry" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="option" aria-pressed={edition === "java"} onClick={() => setEdition("java")}>
            Java (komputer)
          </button>
          <button type="button" className="option" aria-pressed={edition === "bedrock"} onClick={() => setEdition("bedrock")}>
            Bedrock (telefon, konsola)
          </button>
        </div>
        <label className="stack-tight">
          Adres serwera
          <span className="tool-inline">
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder={edition === "java" ? "play.mojserwer.pl" : "mojserwer.pl:19132"}
              maxLength={255}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
            />
            <button type="submit" disabled={busy || !address.trim()}>
              <Search size={16} aria-hidden /> {busy ? "Sprawdzam…" : "Sprawdź"}
            </button>
          </span>
        </label>
        {edition === "bedrock" && <p className="muted small">Bez portu sprawdzimy domyślny 19132.</p>}
      </form>

      <div aria-live="polite">
        {answer && !answer.online && (
          <div className="card stack tool-result">
            <p className="row" style={{ justifyContent: "flex-start" }}>
              <span className="chip bad">Offline</span>
              {"ip" in answer && answer.ip && (
                <span className="muted small">
                  {answer.ip}:{answer.port}
                </span>
              )}
            </p>
            <p>{WHY[answer.reason] ?? WHY.offline}</p>
            {answer.reason === "offline" || answer.reason === "timeout" ? (
              <p className="muted small">
                Masz serwer u nas? Włącz go w panelu. Darmowy serwer Java budzi się sam, gdy ktoś dołącza, więc i tak pokaże się jako
                online.
              </p>
            ) : null}
          </div>
        )}
        {answer?.online && (
          <div className="card stack tool-result">
            <div className="row" style={{ justifyContent: "flex-start" }}>
              {sleeping ? <span className="chip warn">Śpi</span> : <span className="chip ok">Online</span>}
              <span className="muted small">
                {answer.ip}:{answer.port}
                {answer.srv ? " (przez rekord SRV)" : ""} · odpowiedź w {answer.latencyMs} ms
              </span>
            </div>
            <div className="tool-server">
              {answer.favicon ? (
                // A data: URL from the server itself; next/image adds nothing for it.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={answer.favicon} alt="" width={64} height={64} className="tool-favicon" />
              ) : (
                <span className="tool-favicon tool-favicon-empty" aria-hidden />
              )}
              <div className="tool-motd">
                {descriptionParts(answer.description).map((p, i) => (
                  <span
                    key={i}
                    style={{
                      color: p.color,
                      fontWeight: p.bold ? 700 : undefined,
                      fontStyle: p.italic ? "italic" : undefined,
                      textDecoration: [p.underline && "underline", p.strike && "line-through"].filter(Boolean).join(" ") || undefined,
                      filter: p.obfuscated ? "blur(3px)" : undefined,
                    }}
                  >
                    {p.text}
                  </span>
                ))}
              </div>
              <span className="tool-players">
                {answer.players.online}/{answer.players.max}
              </span>
            </div>
            {sleeping ? (
              <p>Serwer śpi, bo nikt na nim nie gra. Wejdź na niego w grze, a obudzi się w kilkanaście sekund.</p>
            ) : (
              <dl className="tool-facts">
                <dt>Wersja</dt>
                <dd>{answer.version || "nieznana"}</dd>
                <dt>Gracze</dt>
                <dd>
                  {answer.players.online} z {answer.players.max}
                  {answer.players.sample.length > 0 && <span className="muted"> ({answer.players.sample.join(", ")})</span>}
                </dd>
              </dl>
            )}
          </div>
        )}
      </div>

      <div className="card stack">
        <h2 className="row-inline" style={{ margin: 0 }}>
          <Wifi size={20} aria-hidden /> Test pingu do naszych serwerów
        </h2>
        <p className="muted">
          Sprawdza, jak szybko Twój internet łączy się z naszymi maszynami w Niemczech. Mniej więcej taki ping zobaczysz w grze na serwerze u
          nas.
        </p>
        <div className="row" style={{ justifyContent: "flex-start" }}>
          <button type="button" className="secondary" onClick={runPing} disabled={pinging}>
            {pinging ? "Mierzę…" : ping === null ? "Zmierz ping" : "Zmierz jeszcze raz"}
          </button>
          {ping !== null && (
            <span className="row-inline" aria-live="polite">
              <strong className="tool-ping">{ping} ms</strong>
              <span className={`chip ${pingLabel(ping).cls}`}>{pingLabel(ping).text}</span>
            </span>
          )}
        </div>
        <p className="muted small">Wynik z przeglądarki bywa o kilka ms wyższy niż w grze. Wi‑Fi i pobieranie plików w tle podnoszą ping.</p>
      </div>
    </div>
  );
}
