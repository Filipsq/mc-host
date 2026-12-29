"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import type { Plan } from "@prisma/client";
import { format, type Messages } from "@/i18n/messages";
import { CURATED_PACKS, LOADER_NAMES, isModLoader, planAtLeast, type ModLoader } from "@/lib/modpacks";
import { MOD_DEFAULT_VERSION } from "@/lib/settings";
import { SERVER_TYPES, minPlanFor, ramFor, typeGame, type ServerType } from "@/lib/serverType";
import { LoaderFields, PackFields, pickedCurseforge, type CurseforgeOption } from "@/app/dashboard/new/ModFields";
import { useServerJob } from "../JobProvider";
import { changeTypeAction } from "./actions";

type Props = {
  id: string;
  current: { type: ServerType; loader?: string; version: string; pack?: string };
  plan: Plan;
  planNames: Record<Plan, string>;
  planRam: Record<Plan, number>;
  packIcons: Record<string, string | undefined>;
  locale: string;
  notes: { backup: boolean; modsMoved: boolean; plugins: boolean };
  curseforge: boolean; // whether CurseForge links work
  cfPacks: CurseforgeOption[]; // the most popular CurseForge packs
  pickedMods: string[]; // Modrinth mods picked on a plain server's Mods page, added when it switches to mods
  loaderVersions: Record<ModLoader, string[]>; // versions each mod loader offers (offeredLoaderVersions)
  modsLatest?: string; // the release "Najnowsza" stands for on a mod loader
  t: Messages["serverType"];
  server: Messages["server"];
  /** The "Install modpack" page: only the modpack picker, with its own button. */
  modpackOnly?: { submit: string; submitting: string };
};

export default function TypeForm({ id, current, plan, planNames, planRam, packIcons, locale, notes, curseforge, cfPacks, pickedMods, loaderVersions, modsLatest, t, server, modpackOnly }: Props) {
  const [state, action, pending] = useActionState(changeTypeAction.bind(null, id), {});
  const { ask, watch } = useServerJob();
  useEffect(() => {
    if (state.started) watch();
  }, [state, watch]);
  const v = state.values ?? {};
  // Starts on something other than what the server runs, since that's what the page is for.
  const [type, setType] = useState<ServerType>(
    modpackOnly ? "modpack" : (v.type as ServerType | undefined) ?? (current.type === "mods" && pickedMods.length === 0 ? "modpack" : "mods"),
  );
  const [loader, setLoader] = useState<ModLoader>(isModLoader(v.loader) ? v.loader : isModLoader(current.loader) ? current.loader : "fabric");
  const [modVersion, setModVersion] = useState(v.modVersion ?? (current.type === "mods" ? current.version : MOD_DEFAULT_VERSION));
  const [pack, setPack] = useState(v.pack ?? CURATED_PACKS[0].slug);

  const curated = CURATED_PACKS.find((p) => p.slug === pack);
  const cfPack = type === "modpack" ? pickedCurseforge(pack, cfPacks) : undefined;
  const minPlan = minPlanFor(type);
  const tooSmall = !planAtLeast(plan, minPlan);
  const wanted = cfPack?.ramGb ?? ramFor(type, pack);
  const ramLow = !tooSmall && wanted > planRam[plan];
  const name =
    type === "mods" ? LOADER_NAMES[loader] : type === "modpack" ? (curated?.title ?? cfPack?.title ?? server.packOther) : server.games[typeGame(type).id];

  return (
    <form
      className="card stack"
      // `action` only serves a submit made before the page's script has loaded.
      action={action}
      onSubmit={async (e) => {
        // Submitted by hand rather than through `action`, which would reset the choices after an error.
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const go = await ask({ title: format(t.confirmTitle, { type: name }), text: t.confirm, submit: modpackOnly?.submit ?? t.submit });
        if (!go) return;
        data.set("backup", go.backup ? "on" : "off");
        startTransition(() => action(data));
      }}
    >
      {type === "mods" && pickedMods.length > 0 && <input type="hidden" name="mods" value={pickedMods.join(",")} />}
      <fieldset className="stack" hidden={!!modpackOnly}>
        <legend>{t.type}</legend>
        <div className="plan-options">
          {SERVER_TYPES.map((st) => {
            const game = typeGame(st);
            return (
              <label key={st} className="choice plan-choice">
                <input type="radio" name="type" value={st} checked={type === st} onChange={() => setType(st)} />
                <span className="stack-tight">
                  <span>
                    <strong>{st === "vanilla" ? server.kinds.vanilla : server.games[game.id]}</strong>{" "}
                    {st === current.type && <span className="chip small-chip">{t.current}</span>}
                  </span>
                  <span className="muted small">{st === "vanilla" ? server.kindHints.vanilla : server.gameHints[game.id]}</span>
                  <span className="ram-pill">{format(server.ramFrom, { gb: game.ramGb })}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {type === "mods" && <LoaderFields t={server} loader={loader} version={modVersion} onLoader={setLoader} onVersion={setModVersion} versions={loaderVersions} latest={modsLatest} />}
      {type === "modpack" && (
        <PackFields
          t={server}
          pack={pack}
          onPack={setPack}
          packIcons={packIcons}
          planName={(p) => planNames[p]}
          locale={locale}
          initialLink={v.packLink}
          curseforge={curseforge}
          cfPacks={cfPacks}
        />
      )}

      {tooSmall ? (
        <div className="notice warn row">
          <span>{format(t.needsPlan, { type: name, plan: planNames[minPlan], gb: planRam[minPlan], current: planNames[plan] })}</span>
          <Link className="button small" href={`/dashboard/servers/${id}/billing`}>
            {t.changePlan}
          </Link>
        </div>
      ) : (
        ramLow && <p className="notice warn">{format(type === "modpack" ? t.packRamLow : server.ramLow, { game: name, gb: wanted, plan: planRam[plan] })}</p>
      )}
      <ul className="muted small type-notes">
        {notes.backup && <li>{t.backupNote}</li>}
        {notes.modsMoved && <li>{t.modsMoved}</li>}
        {type === "mods" && pickedMods.length > 0 && <li>{format(t.pickedMods, { n: pickedMods.length })}</li>}
        {notes.plugins && type !== "vanilla" && type !== "skymap" && type !== "minigames" && type !== "skyblock" && type !== "oneblock" && <li>{t.pluginsDropped}</li>}
      </ul>
      {state.error && <p className="error">{(t.errors as Record<string, string>)[state.error] ?? (server.errors as Record<string, string>)[state.error] ?? t.errors.failed}</p>}
      <button type="submit" disabled={pending || tooSmall}>
        {pending ? (modpackOnly?.submitting ?? t.submitting) : (modpackOnly?.submit ?? t.submit)}
      </button>
    </form>
  );
}
