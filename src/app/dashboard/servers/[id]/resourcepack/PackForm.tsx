"use client";

import { startTransition, useActionState, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { removePackAction, savePackAction, type PackState } from "./actions";
import { PACK_PROMPT_MAX } from "@/lib/settings";
import { fileSize } from "@/lib/fileSize";
import { format, type Messages } from "@/i18n/messages";

// file: picked here and not saved yet. The pack higher on the list wins.
type Pack = { id: string; name: string; size: number; file?: File };

type Props = {
  serverId: string;
  initial: { url: string; packs: Pack[]; required: boolean; prompt: string };
  maxBytes: number;
  maxPacks: number;
  locale: string;
  running: boolean; // saving restarts it
  t: Messages["resourcePack"];
};

type UploadError = NonNullable<PackState["error"]>;

/** Sends the .zip into the server's files, with progress; the save that follows checks it. */
function sendPack(serverId: string, id: string, file: File, onProgress: (percent: number) => void): Promise<UploadError | null> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `/api/servers/${serverId}/resourcepack?pack=${id}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.floor((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status < 300) return resolve(null);
      try {
        resolve(JSON.parse(xhr.responseText).error ?? "uploadFailed");
      } catch {
        resolve(xhr.status === 413 ? "tooBig" : "uploadFailed");
      }
    };
    xhr.onerror = () => resolve("uploadFailed");
    onProgress(0);
    xhr.send(file);
  });
}

export default function PackForm({ serverId, initial, maxBytes, maxPacks, locale, running, t }: Props) {
  const [state, action, pending] = useActionState(savePackAction.bind(null, serverId), {});
  const [removed, setRemoved] = useState<PackState>({});
  const [removing, startRemove] = useTransition();
  const has = initial.url !== "" && !removed.removed;
  // A new pack starts with uploading a file; a saved link stays a link.
  const [source, setSource] = useState<"upload" | "link">(has && initial.packs.length === 0 ? "link" : "upload");
  const [allPacks, setAllPacks] = useState<Pack[]>(initial.packs);
  const packs = allPacks.filter((p) => !state.dropped?.includes(p.id));
  const sent = useRef(new Set<string>()); // uploaded already: a second try only sends the rest
  const [progress, setProgress] = useState<{ percent: number; name: string } | null>(null);
  const [uploadError, setUploadError] = useState<PackState | null>(null);
  const [answered, setAnswered] = useState<PackState | null>(null); // an error about a list that has changed since
  const result: PackState = uploadError ?? (removed.removed || removed.error ? removed : state.error && state === answered ? {} : state);
  const busy = pending || removing || progress !== null;

  function setPacks(next: Pack[]) {
    setAllPacks(next);
    setUploadError(null);
    setAnswered(state);
  }

  function add(files: File[]) {
    setUploadError(null);
    const wrong = files.find((f) => !f.name.toLowerCase().endsWith(".zip") || f.size > maxBytes);
    if (wrong) return setUploadError({ error: wrong.size > maxBytes ? "tooBig" : "notZip", pack: { id: "", name: wrong.name } });
    if (packs.length + files.length > maxPacks) return setUploadError({ error: "tooMany" });
    const added = files.map((file) => ({ id: crypto.randomUUID().replaceAll("-", ""), name: file.name, size: file.size, file }));
    setPacks([...packs, ...added]);
  }

  function move(i: number, by: -1 | 1) {
    const next = [...packs];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setPacks(next);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    setUploadError(null);
    setRemoved({});
    if (source === "upload") {
      if (packs.length === 0) return setUploadError({ error: "noFile" });
      // The server deleted the file it refused.
      if (state.pack) sent.current.delete(state.pack.id);
      for (const { id, name, file } of packs) {
        if (!file || sent.current.has(id)) continue;
        const failed = await sendPack(serverId, id, file, (percent) => setProgress({ percent, name }));
        setProgress(null);
        if (failed) return setUploadError({ error: failed, pack: { id, name } });
        sent.current.add(id);
      }
      data.set("packs", JSON.stringify(packs.map(({ id, name }) => ({ id, name }))));
    }
    startTransition(() => action(data));
  }

  return (
    <form onSubmit={submit} className="card stack">
      <input type="hidden" name="source" value={source} />
      <div className="row">
        <label className="check">
          <input type="radio" name="sourcePick" checked={source === "upload"} onChange={() => setSource("upload")} />
          <span>{t.sourceUpload}</span>
        </label>
        <label className="check">
          <input type="radio" name="sourcePick" checked={source === "link"} onChange={() => setSource("link")} />
          <span>{t.sourceLink}</span>
        </label>
      </div>
      {source === "upload" ? (
        <div className="stack">
          {packs.length > 0 && (
            <ol className="pack-list">
              {packs.map((p, i) => (
                <li key={p.id}>
                  <span className="stack-tight">
                    <span className="pack-name">{p.name || t.oldPack}</span>
                    {(p.size > 0 || p.file) && (
                      <span className="muted small">
                        {fileSize(p.size, locale)}
                        {p.file && !(state.saved && sent.current.has(p.id)) && ` · ${t.notSaved}`}
                      </span>
                    )}
                  </span>
                  <span className="row-inline">
                    {packs.length > 1 && (
                      <>
                        <button type="button" className="secondary" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={format(t.moveUp, { name: p.name || t.oldPack })}>
                          <ArrowUp size={16} aria-hidden />
                        </button>
                        <button type="button" className="secondary" disabled={busy || i === packs.length - 1} onClick={() => move(i, 1)} aria-label={format(t.moveDown, { name: p.name || t.oldPack })}>
                          <ArrowDown size={16} aria-hidden />
                        </button>
                      </>
                    )}
                    <button type="button" className="secondary" disabled={busy} onClick={() => setPacks(packs.filter((x) => x.id !== p.id))} aria-label={format(t.removeOne, { name: p.name || t.oldPack })}>
                      <Trash2 size={16} aria-hidden />
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          )}
          {packs.length > 1 && <p className="muted small">{t.orderHint}</p>}
          <label>
            {packs.length > 0 ? t.addMore : t.file}
            <input
              key={packs.map((p) => p.id).join()} // a mark about a refused pack goes once the list changes
              type="file"
              multiple
              accept=".zip,application/zip"
              disabled={busy}
              onChange={(e) => {
                add([...(e.target.files ?? [])]);
                e.target.value = ""; // the same file can be picked again
              }}
            />
            <span className="muted small">{format(t.fileHint, { max: maxPacks })}</span>
          </label>
        </div>
      ) : (
        <label>
          {t.url}
          <input
            name="url"
            type="url"
            required
            placeholder="https://www.dropbox.com/…/paczka.zip?dl=1"
            defaultValue={has && initial.packs.length === 0 ? initial.url : ""}
          />
          <span className="muted small">{t.urlHint}</span>
        </label>
      )}
      <label className="check">
        <input name="required" type="checkbox" defaultChecked={has && initial.required} />
        <span className="stack-tight">
          <span>{t.required}</span>
          <span className="muted small">{t.requiredHint}</span>
        </span>
      </label>
      <label>
        {t.prompt}
        <input name="prompt" maxLength={PACK_PROMPT_MAX} placeholder={t.promptPlaceholder} defaultValue={has ? initial.prompt : ""} />
        <span className="muted small">{t.promptHint}</span>
      </label>
      {running && <p className="notice warn small">{t.restartNote}</p>}
      {progress !== null && <p className="muted small">{format(t.uploading, progress)}</p>}
      {pending && <p className="muted small">{t.checking}</p>}
      {!busy && result.saved && <p className="notice small">{t.saved}</p>}
      {!busy && !!result.dropped?.length && <p className="notice warn small">{t.dropped}</p>}
      {!busy &&
        result.warnings?.map((w, i) => (
          <p key={i} className="notice warn small">
            {w.name && <strong>{w.name}: </strong>}
            {t.warnings[w.warning]}
          </p>
        ))}
      {!busy && !!result.notes?.conflicts && (
        <p className="notice small pack-name">{format(t.conflicts, { count: result.notes.conflicts, examples: result.notes.examples.join(", ") })}</p>
      )}
      {!busy && !!result.notes?.iconClashes && <p className="notice warn small">{format(t.iconClashes, { count: result.notes.iconClashes })}</p>}
      {!busy && result.removed && <p className="notice small">{t.removed}</p>}
      {!busy && result.error && (
        <p className="error">
          {result.pack && <strong>{result.pack.name || t.oldPack}: </strong>}
          {t.errors[result.error]}
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={busy}>
          {progress !== null ? format(t.uploading, progress) : pending ? t.checking : t.save}
        </button>
        {has && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => startRemove(async () => {
                const done = await removePackAction(serverId);
                setRemoved(done);
                setUploadError(null);
                if (done.removed) {
                  setPacks([]);
                  sent.current.clear();
                }
              })}
          >
            {packs.length > 1 ? t.removeAll : t.remove}
          </button>
        )}
      </div>
    </form>
  );
}
