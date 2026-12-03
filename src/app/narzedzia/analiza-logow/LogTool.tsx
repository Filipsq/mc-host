"use client";

import { useEffect, useRef, useState } from "react";
import { FileUp, Search } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import { analyzeLog, type LogSummary } from "@/lib/tools/logAnalysis";

const MAX_BYTES = 20 * 1024 * 1024;

async function readFile(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new Error("big");
  if (file.name.endsWith(".gz")) {
    const stream = file.stream().pipeThrough(new DecompressionStream("gzip"));
    return await new Response(stream).text();
  }
  return await file.text();
}

type Props = {
  hintsText: Messages["server"]["hints"];
  /** Opened from the panel: read this server's logs/latest.log right away. */
  serverId?: string;
};

export default function LogTool({ hintsText, serverId }: Props) {
  const [text, setText] = useState("");
  const [summary, setSummary] = useState<LogSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const loaded = useRef(false);

  const run = (log: string) => {
    setError(null);
    if (!log.trim()) return setError("Wklej log albo wybierz plik.");
    setSummary(analyzeLog(log));
  };

  useEffect(() => {
    if (!serverId || loaded.current) return;
    loaded.current = true;
    setLoading(true);
    fetch(`/api/servers/${encodeURIComponent(serverId)}/files?path=${encodeURIComponent("logs/latest.log")}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const log = await res.text();
        setText(log.length > 400_000 ? log.slice(-400_000) : log);
        run(log);
      })
      .catch(() => setError("Nie udało się odczytać logs/latest.log. Serwer musi być choć raz włączony, a Ty musisz mieć dostęp do plików."))
      .finally(() => setLoading(false));
  }, [serverId]);

  const missing = summary?.missing.map((m) => `„${m}”`).join(", ") ?? "";

  return (
    <div className="stack tool">
      <div className="card stack">
        <label className="stack-tight">
          Log serwera
          <textarea
            className="tool-output"
            rows={8}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Wklej tutaj zawartość latest.log albo raportu z crasha (crash-reports)"
            spellCheck={false}
          />
        </label>
        <div className="row" style={{ justifyContent: "flex-start" }}>
          <button type="button" onClick={() => run(text)} disabled={loading}>
            <Search size={16} aria-hidden /> {loading ? "Wczytuję log serwera…" : "Sprawdź log"}
          </button>
          <label className="button secondary">
            <FileUp size={16} aria-hidden /> Wybierz plik
            <input
              type="file"
              accept=".log,.txt,.gz,text/plain"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const log = await readFile(file);
                  setText(log.length > 400_000 ? log.slice(-400_000) : log);
                  run(log);
                } catch {
                  setError("Nie da się odczytać tego pliku. Wybierz latest.log, plik .txt albo .log.gz do 20 MB.");
                }
              }}
            />
          </label>
        </div>
        <p className="muted small">Log czytamy w Twojej przeglądarce. Nie wysyłamy go nigdzie i nie zapisujemy.</p>
      </div>

      {error && <p className="error">{error}</p>}

      {summary && (
        <div className="stack" aria-live="polite">
          <div className="card stack">
            <h2 style={{ margin: 0 }}>Podsumowanie</h2>
            <dl className="tool-facts">
              <dt>Silnik</dt>
              <dd>{summary.software ?? "nie widać w logu"}</dd>
              <dt>Minecraft</dt>
              <dd>{summary.mcVersion ?? "nie widać w logu"}</dd>
              <dt>Uruchomienie</dt>
              <dd>
                {summary.started ? (
                  <span className="chip ok">Serwer wystartował{summary.startSeconds !== null ? ` w ${summary.startSeconds} s` : ""}</span>
                ) : (
                  <span className="chip bad">Serwer nie doszedł do „Done”</span>
                )}
              </dd>
              {summary.overloaded > 0 && (
                <>
                  <dt>Lagi</dt>
                  <dd>„Can&apos;t keep up” {summary.overloaded} razy</dd>
                </>
              )}
            </dl>
          </div>

          {summary.hints.length > 0 ? (
            <div className="stack">
              <h2 style={{ margin: 0 }}>Co jest nie tak i jak to naprawić</h2>
              {summary.hints.map((h) => (
                <p key={h} className="notice warn">
                  <strong>{hintsText.list[h].title.replace("{mods}", missing)}</strong>
                  <br />
                  {hintsText.list[h].fix.replace("{mods}", missing)}
                </p>
              ))}
            </div>
          ) : (
            <p className="notice">
              Nie widzimy żadnego ze znanych problemów.{" "}
              {summary.errors.length > 0 ? "Poniżej są błędy z logu, które warto sprawdzić." : "Log wygląda czysto."}
            </p>
          )}

          {summary.errors.length > 0 && (
            <div className="card stack">
              <h2 style={{ margin: 0 }}>Błędy w logu ({summary.errors.length})</h2>
              <ul className="log-errors">
                {summary.errors.map((e) => (
                  <li key={e.text}>
                    <code>{e.text}</code>
                    {e.count > 1 && <span className="muted small"> ×{e.count}</span>}
                  </li>
                ))}
              </ul>
              <p className="muted small">
                Błąd z nazwą pluginu lub moda zwykle znaczy, że jest on na inną wersję Minecrafta. Usuń go albo pobierz wersję pasującą do
                serwera.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
