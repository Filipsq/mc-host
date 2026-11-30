"use client";

import { useState, useTransition } from "react";
import { Check, Plus, RotateCw, Trash2 } from "lucide-react";
import { addCurseforgeLinkAction, addPluginAction, addSiteLinkAction, addPluginSetAction, addWorkshopModAction, applyPluginsAction, removePluginAction, setPluginVersionAction, type PluginResult } from "./actions";
import type { Messages } from "@/i18n/messages";
import { format } from "@/i18n/messages";
import AlphaModsDialog, { type AlphaT } from "../AlphaModsDialog";
import MissingLibsDialog, { type MissingLib, type MissingLibsT } from "../MissingLibsDialog";

type T = Messages["plugins"];

// Saving says whether the server picks the change up when it next starts (it was off) or once it's restarted.
function useSave(t: T) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const save = (action: () => Promise<PluginResult>) =>
    startTransition(async () => {
      const res = await action();
      // Not added yet: a window asks first (AddPluginButton).
      if (res.alpha || res.missingLibs) setMessage(null);
      else if (res.error) setMessage({ text: format(t.errors[res.error], { name: res.name ?? "", version: res.version ?? "" }), error: true });
      else setMessage({ text: res.pending ? t.savedRunning : t.savedOffline, error: false });
    });
  return { pending, message, save };
}

function Message({ message }: { message: { text: string; error: boolean } | null }) {
  return message && <span className={message.error ? "error small" : "muted small"}>{message.text}</span>;
}

/**
 * Adds a plugin or mod. A mod that needs a library with no build for the server's Minecraft says
 * so first, in a window (`libsT` has its words, `mcLabel` names the server's loader and version);
 * the owner may still add it. A mod that needs alpha builds (itself or a library it needs) asks
 * first, in a window, whether to allow alpha mods on this server (`alphaT` has its words).
 */
export function AddPluginButton({
  id,
  pluginId,
  added,
  t,
  alphaT,
  libsT,
  mcLabel,
}: {
  id: string;
  pluginId: string;
  added: boolean;
  t: T;
  alphaT?: AlphaT;
  libsT?: MissingLibsT;
  mcLabel?: string;
}) {
  const { pending, message, save } = useSave(t);
  const [alpha, setAlpha] = useState<string[] | null>(null);
  const [libs, setLibs] = useState<MissingLib[] | null>(null);
  const [anyway, setAnyway] = useState(false);
  const add = (allowAlpha: boolean, tryAnyway: boolean) => async () => {
    const res = await addPluginAction(id, pluginId, allowAlpha, tryAnyway);
    setLibs(res.missingLibs && libsT ? res.missingLibs : null);
    setAlpha(res.alpha && alphaT ? res.alpha : null);
    if (res.alpha) setAnyway(tryAnyway);
    // Without a window's words, say plainly why it wasn't added.
    return (res.alpha && !alphaT) || (res.missingLibs && !libsT) ? { error: "failed" as const } : res;
  };
  return (
    <span className="plugin-action">
      <button className="secondary small" disabled={added || pending} onClick={() => save(add(false, false))}>
        {added ? <Check size={15} aria-hidden /> : <Plus size={15} aria-hidden />} {added ? t.added : t.install}
      </button>
      <Message message={alpha || libs ? null : message} />
      {libsT && (
        <MissingLibsDialog
          open={libs !== null}
          when="add"
          libs={libs ?? []}
          version={mcLabel ?? ""}
          pending={pending}
          onYes={() => save(add(false, true))}
          onNo={() => setLibs(null)}
          t={libsT}
        />
      )}
      {alphaT && (
        <AlphaModsDialog
          open={alpha !== null}
          when="add"
          mods={alpha ?? []}
          pending={pending}
          onYes={() => save(add(true, anyway))}
          onNo={() => setAlpha(null)}
          t={alphaT}
        />
      )}
    </span>
  );
}

export function AddSetButton({ id, setId, added, t }: { id: string; setId: string; added: boolean; t: T }) {
  const { pending, message, save } = useSave(t);
  return (
    <span className="plugin-action">
      <button className="secondary small" disabled={added || pending} onClick={() => save(() => addPluginSetAction(id, setId))}>
        {added ? <Check size={15} aria-hidden /> : <Plus size={15} aria-hidden />} {added ? t.setAdded : t.addSet}
      </button>
      <Message message={message} />
    </span>
  );
}

export function RemovePluginButton({ id, pluginId, title, t }: { id: string; pluginId: string; title: string; t: T }) {
  const { pending, message, save } = useSave(t);
  return (
    <span className="plugin-action">
      <button
        className="secondary small"
        disabled={pending}
        onClick={() => {
          if (confirm(format(t.removeConfirm, { title }))) save(() => removePluginAction(id, pluginId));
        }}
      >
        <Trash2 size={15} aria-hidden /> {t.remove}
      </button>
      <Message message={message} />
    </span>
  );
}

/** Adds a tModLoader mod by its Steam Workshop link or ID, a mod by its CurseForge link, or a plugin by its Hangar or SpigotMC link. */
export function AddWorkshopForm({ id, t, placeholder, site = "workshop" }: { id: string; t: T; placeholder: string; site?: "workshop" | "curseforge" | "site" }) {
  const { pending, message, save } = useSave(t);
  const [input, setInput] = useState("");
  return (
    <form
      className="plugin-search"
      onSubmit={(e) => {
        e.preventDefault();
        if (input.trim()) save(() =>
            site === "curseforge" ? addCurseforgeLinkAction(id, input) : site === "site" ? addSiteLinkAction(id, input) : addWorkshopModAction(id, input),
          );
      }}
    >
      <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={300} spellCheck={false} />
      <button disabled={pending}>
        <Plus size={16} aria-hidden /> {t.install}
      </button>
      <Message message={message} />
    </form>
  );
}

/** Shown while the running server still has the old plugins, and once it's restarting with the new ones. */
export function ApplyPlugins({ id, pending: changed, t }: { id: string; pending: boolean; t: T }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<PluginResult | null>(null);
  if (!changed) return result && !result.error ? <p className="notice success">{t.applied}</p> : null;
  return (
    <div className="notice row">
      <span>{t.pending}</span>
      <button className="small" disabled={pending} onClick={() => startTransition(async () => setResult(await applyPluginsAction(id)))}>
        <RotateCw size={15} aria-hidden /> {pending ? t.applying : t.apply}
      </button>
      {result?.error && <span className="error small">{format(t.errors[result.error], { name: result.name ?? "", version: result.version ?? "" })}</span>}
    </div>
  );
}

/** Picks which build of a Modrinth plugin or mod the server installs; "" is the newest one. */
export function PluginVersionPicker({
  id,
  pluginId,
  picked,
  options,
  autoLabel,
  t,
}: {
  id: string;
  pluginId: string;
  picked: string;
  options: { id: string; label: string }[];
  autoLabel: string;
  t: T;
}) {
  const { pending, message, save } = useSave(t);
  const [value, setValue] = useState(picked);
  return (
    <span className="plugin-version">
      <select
        aria-label={t.buildLabel}
        value={value}
        disabled={pending}
        onChange={(e) => {
          const build = e.target.value;
          setValue(build);
          save(() => setPluginVersionAction(id, pluginId, build));
        }}
      >
        <option value="">{autoLabel}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <Message message={message} />
    </span>
  );
}
