"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import type { Edition } from "@prisma/client";
import { saveSettingsAction } from "../../actions";
import { DIFFICULTIES, GAME_MODES, MOTD_MAX, SPAWN_PROTECTION_MAX, VIEW_DISTANCE_MIN, isDowngrade } from "@/lib/settings";
import { format, type Messages } from "@/i18n/messages";
import { MOTD_RAW_MAX, motdVisible } from "@/lib/motd";
import { useServerJob } from "../JobProvider";
import { useFormDirty } from "./useFormDirty";
import MotdPalette from "./MotdPalette";
import MotdPreview from "./MotdPreview";

type Props = {
  /** How "Najnowsza" reads in the picker, with its number when known: "Najnowsza (26.1.2)". */
  latestLabel?: string;
  serverId: string;
  edition: Edition;
  name: string;
  versions: string[];
  versionNote?: string; // shown instead of the version picker when the version isn't up to the owner
  versionHint?: string; // replaces the usual hint under the version picker
  playerLimit: number; // the most the plan allows
  viewDistance: { max: number; def: number }; // the plan's range and default, in chunks
  // Java only; offered on Paper servers, and on mod loaders only on the versions their login mod runs on
  nonPremium?: { offered: boolean; on: boolean; ownLogin?: boolean; loginHint: string };
  crossplay?: { offered: boolean; on: boolean; host: string; port: number }; // the same, with where Bedrock players join
  hubLink?: { offered: boolean; on: boolean }; // Java only: /hub to the network's hub (src/lib/hubLink.ts)
  modLoader?: boolean; // Fabric/Forge/NeoForge: a version change updates the mods and starts a new world
  alphaMods?: boolean; // mod loaders only: mods with only alpha builds may install
  initial: {
    version: string;
    gameMode: string;
    difficulty: string;
    motd: string;
    pvp: boolean;
    maxPlayers: number;
    allowFlight: boolean;
    hardcore: boolean;
    commandBlocks: boolean;
    allowNether: boolean;
    allowEnd: boolean;
    forceGamemode: boolean;
    spawnMonsters: boolean;
    spawnProtection: number;
    viewDistance: number;
    whitelist: boolean;
    players: string;
  };
  t: Messages["settings"];
};

export default function SettingsForm({ serverId, edition, name, versions, latestLabel, versionNote, versionHint, playerLimit, viewDistance, nonPremium, crossplay, hubLink, modLoader, alphaMods, initial, t }: Props) {
  const [state, action, pending] = useActionState(saveSettingsAction.bind(null, serverId), {});
  const { ask, watch } = useServerJob();
  useEffect(() => {
    if (state.started) watch();
  }, [state, watch]);
  const { form, dirty, check } = useFormDirty(state.started && state, t.unsavedLeave);
  const [version, setVersion] = useState(initial.version);
  const [whitelist, setWhitelist] = useState(initial.whitelist);
  const [motd, setMotd] = useState(initial.motd);
  const motdInput = useRef<HTMLInputElement>(null);
  const [nonPremiumOn, setNonPremiumOn] = useState(nonPremium?.on ?? false);
  const [view, setView] = useState(initial.viewDistance);
  const java = edition === "JAVA";
  const nonPremiumOffered = nonPremium?.offered;
  const label = (v: string) => (v === "LATEST" ? (latestLabel ?? t.latest) : v);

  return (
    <form
      ref={form}
      onChange={check}
      className="card stack"
      // `action` only serves a submit made before the page's script has loaded.
      action={action}
      onSubmit={async (e) => {
        // Submitted by hand rather than through `action`, which would reset every field after an error.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        // Another version changes the whole server: asked first, with the backup to choose.
        if (version !== initial.version) {
          const text = modLoader ? t.modsVersionConfirm : isDowngrade(initial.version, version) ? t.downgradeConfirm : t.versionConfirm;
          const go = await ask({ title: t.versionConfirmTitle.replace("{version}", label(version)), text, submit: t.versionConfirmSubmit });
          if (!go) return;
          data.set("backup", go.backup ? "on" : "off");
        }
        startTransition(() => action(data));
      }}
    >
      {java && versionNote && (
        <div className="stack-tight">
          <span>{t.version}</span>
          <span className="muted small">{versionNote}</span>
        </div>
      )}
      {java && !versionNote && (
        <label>
          {t.version}
          <select name="version" value={version} onChange={(e) => setVersion(e.target.value)}>
            {versions.map((v) => (
              <option key={v} value={v}>
                {label(v)}
              </option>
            ))}
          </select>
          <span className="muted small">{versionHint ?? t.versionHint}</span>
        </label>
      )}
      <fieldset className="stack">
        <legend>{t.gameMode}</legend>
        <div className="option-row">
          {GAME_MODES.map((m) => (
            <label key={m} className="choice">
              <input type="radio" name="gameMode" value={m} defaultChecked={initial.gameMode === m} />
              <span>{t.modes[m]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        {t.difficulty}
        <select name="difficulty" defaultValue={initial.difficulty}>
          {DIFFICULTIES.map((d) => (
            <option key={d} value={d}>
              {t.difficulties[d]}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t.motd}
        <input ref={motdInput} name="motd" value={motd} onChange={(e) => setMotd(e.target.value)} maxLength={MOTD_RAW_MAX} placeholder={name} />
        <span className="muted small">{format(t.motdColorHint, { n: MOTD_MAX })}</span>
        <MotdPalette t={t.motdPalette} input={motdInput} motd={motd} setMotd={setMotd} />
        <MotdPreview motd={motd || name} label={t.motdPreview} />
        {motdVisible(motd).length > MOTD_MAX && <span className="error small">{t.errors.motdTooLong}</span>}
      </label>
      <label>
        {t.maxPlayers}
        <input name="maxPlayers" type="number" min={1} max={playerLimit} required defaultValue={initial.maxPlayers} />
        <span className="muted small">{format(t.maxPlayersHint, { n: playerLimit })}</span>
      </label>
      {java && (
        <label className="check">
          <input type="checkbox" name="pvp" defaultChecked={initial.pvp} />
          <span>{t.pvp}</span>
        </label>
      )}
      {java && (
        <>
          <label className="check">
            <input type="checkbox" name="allowFlight" defaultChecked={initial.allowFlight} />
            <span className="stack-tight">
              <span>{t.allowFlight}</span>
              <span className="muted small">{t.allowFlightHint}</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" name="hardcore" defaultChecked={initial.hardcore} />
            <span className="stack-tight">
              <span>{t.hardcore}</span>
              <span className="muted small">{t.hardcoreHint}</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" name="commandBlocks" defaultChecked={initial.commandBlocks} />
            <span>{t.commandBlocks}</span>
          </label>
          <label className="check">
            <input type="checkbox" name="allowNether" defaultChecked={initial.allowNether} />
            <span className="stack-tight">
              <span>{t.allowNether}</span>
              <span className="muted small">{t.allowNetherHint}</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" name="allowEnd" defaultChecked={initial.allowEnd} />
            <span className="stack-tight">
              <span>{t.allowEnd}</span>
              <span className="muted small">{t.allowEndHint}</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" name="spawnMonsters" defaultChecked={initial.spawnMonsters} />
            <span className="stack-tight">
              <span>{t.spawnMonsters}</span>
              <span className="muted small">{t.spawnMonstersHint}</span>
            </span>
          </label>
          <label className="check">
            <input type="checkbox" name="forceGamemode" defaultChecked={initial.forceGamemode} />
            <span className="stack-tight">
              <span>{t.forceGamemode}</span>
              <span className="muted small">{t.forceGamemodeHint}</span>
            </span>
          </label>
          <label>
            {t.spawnProtection}
            <input name="spawnProtection" type="number" min={0} max={SPAWN_PROTECTION_MAX} required defaultValue={initial.spawnProtection} />
            <span className="muted small">{t.spawnProtectionHint}</span>
          </label>
          <label>
            <span>
              {t.viewDistance}: <strong>{view}</strong>
            </span>
            <input name="viewDistance" type="range" min={VIEW_DISTANCE_MIN} max={viewDistance.max} step={1} value={view} onChange={(e) => setView(Number(e.target.value))} />
            <span className="muted small">{format(t.viewDistanceHint, { min: VIEW_DISTANCE_MIN, max: viewDistance.max, def: viewDistance.def })}</span>
            {view > 12 && <span className="notice warn small">{t.viewDistanceHigh}</span>}
          </label>
        </>
      )}
      {nonPremium && nonPremiumOffered && (
        <label className="check">
          <input type="checkbox" name="nonPremium" checked={nonPremiumOn} onChange={(e) => setNonPremiumOn(e.target.checked)} />
          <span className="stack-tight">
            <span>{t.nonPremium}</span>
            <span className="muted small">{t.nonPremiumHint}</span>
          </span>
        </label>
      )}
      {nonPremium && nonPremiumOffered && nonPremiumOn && (
        <p className="notice warn small">{nonPremium.on && !nonPremium.ownLogin ? t.ourLoginNote : nonPremium.loginHint}</p>
      )}
      {nonPremium && !nonPremiumOffered && (
        <p className="muted small">
          {t.nonPremiumPaperOnly}
        </p>
      )}
      {crossplay?.offered && (
        <label className="check" id="crossplay">
          <input type="checkbox" name="crossplay" defaultChecked={crossplay.on} />
          <span className="stack-tight">
            <span>{t.crossplay}</span>
            <span className="muted small">{format(t.crossplayHint, { host: crossplay.host, port: crossplay.port })} {alphaMods !== undefined && t.crossplayMods}</span>
          </span>
        </label>
      )}
      {crossplay && !crossplay.offered && <p className="muted small">{t.crossplayPaperOnly}</p>}
      {hubLink?.offered && (
        <label className="check">
          <input type="checkbox" name="hubLink" defaultChecked={hubLink.on} />
          <span className="stack-tight">
            <span>{t.hubLink}</span>
            <span className="muted small">{t.hubLinkHint}</span>
          </span>
        </label>
      )}
      {hubLink && !hubLink.offered && <p className="muted small">{t.hubLinkPaperOnly}</p>}
      {alphaMods !== undefined && (
        <label className="check">
          <input type="checkbox" name="alphaMods" defaultChecked={alphaMods} />
          <span className="stack-tight">
            <span>{t.alphaMods}</span>
            <span className="muted small">{t.alphaModsHint}</span>
          </span>
        </label>
      )}
      <label className="check">
        <input type="checkbox" name="whitelist" checked={whitelist} onChange={(e) => setWhitelist(e.target.checked)} />
        <span>{t.whitelist}</span>
      </label>
      {/* Kept in the form while hidden, so turning the list off and on again keeps the names. */}
      <label hidden={!whitelist}>
        {t.players}
        <textarea name="players" defaultValue={initial.players} rows={5} spellCheck={false} />
        <span className="muted small">{java ? t.playersHintJava : t.playersHintBedrock}</span>
      </label>
      <p className="muted small">{t.opHint}</p>
      <p className="muted small">{t.restartNote}</p>
      {state.error && <p className="error">{t.errors[state.error].replace("{player}", state.player ?? "")}</p>}
      <div className={dirty ? "save-bar dirty" : "save-bar"}>
        {dirty && !pending && <span className="small">{t.unsaved}</span>}
        <button type="submit" disabled={pending}>
          {pending ? t.saving : t.save}
        </button>
      </div>
    </form>
  );
}
