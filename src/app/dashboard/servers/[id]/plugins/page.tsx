import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Ban, ExternalLink, Map as MapIcon, Mic, Package, Puzzle } from "lucide-react";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { format, type Messages } from "@/i18n/messages";
import { allows, getServerAccess } from "@/lib/access";
import PanelTitle from "../PanelTitle";
import UndoNotice from "../undo/UndoNotice";
import { ADDON_CATEGORIES, addonBuilds, addonCategory, addonLoaders, autoBuild, getPluginInfos, searchAddonMisses, searchAddons, versionSpan, type AddonBuild, type MissHit } from "@/lib/modrinth";
import { curseforgeEnabled, getCurseforgeModInfos, searchCurseforgeMods } from "@/lib/curseforge";
import { getSitePluginInfos, searchSitePlugins } from "@/lib/sitePlugins";
import { SearchArea, SearchForm, SearchLink, SearchResults } from "@/components/LiveSearch";
import { SourceTag, SourceToggles, interleave, offSource, sameName } from "@/components/ModSources";
import { downloadVersion, versionsToCheck } from "@/lib/addonVersions";
import {
  GAME_MODE_PLUGINS,
  KNOWN_PLUGINS,
  PLUGIN_SETS,
  VOICE_CHAT,
  BLUEMAP,
  addonType,
  curseforgeMod,
  curseforgeModPage,
  hasCurseforgeMod,
  isProjectId,
  islandBuild,
  pinsFor,
  pluginIds,
  pluginPage,
  setFits,
  sitePlugin,
  type PluginSite,
} from "@/lib/plugins";
import { listFiles, listWorlds } from "@/lib/agent";
import { voiceAddress, webMapAddress } from "@/lib/servers";
import CopyButton from "@/components/CopyButton";
import { LOADER_NAMES, isServerKind } from "@/lib/modpacks";
import { shownVersion } from "@/lib/serverType";
import { KNOWN_TMOD_TITLES, POPULAR_TMOD_MODS, workshopPage } from "@/lib/terraria";
import { getWorkshopTitles } from "@/lib/steam";
import JarUpload from "./JarUpload";
import PlayerMods from "../mods/PlayerMods";
import { canChangeFiles } from "@/lib/files";
import { AddPluginButton, AddSetButton, AddWorkshopForm, ApplyPlugins, PluginVersionPicker, RemovePluginButton } from "./PluginButtons";
import { panelTitle } from "@/lib/panelTitle";

/** A name with only its letters and digits, to match "Simple Voice Chat" with simple-voice-chat-2.5.jar. */
const plainName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

const FABRIC_API = "P7dR8mSH"; // added for CurseForge mods that need it

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; src?: string; cat?: string; off?: string }> };

export const generateMetadata = panelTitle((t) => t.plugins.title);

export default async function PluginsPage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, { q = "", src, cat, off: offParam }] = await Promise.all([params, searchParams]);
  const access = await getServerAccess(id, session.user.id);
  if (!access || !allows(access, "plugins")) notFound();
  const { server } = access;
  const [all, { locale }] = await Promise.all([getMessages(), getPreferences()]);
  const type = addonType(server);
  // Mod servers use the same page with mod wording.
  const t = type === "mod" ? { ...all.plugins, ...all.mods } : all.plugins;

  if (!type) {
    return (
      <div className="wide-form stack">
        <PanelTitle page="plugins">{t.title}</PanelTitle>
        <p className="notice">{{ BEDROCK: t.notBedrock, TERRARIA: t.notTerraria, VALHEIM: t.notOtherGame, HYTALE: t.notOtherGame, JAVA: t.notModpack }[server.edition]}</p>
      </div>
    );
  }

  if (type === "workshop") {
    const tw = { ...all.plugins, ...all.mods, ...all.workshop };
    const titles = await getWorkshopTitles(server.plugins);
    return (
      <div className="stack">
        <PanelTitle page="plugins">{tw.title}</PanelTitle>
        <p className="muted">{tw.intro}</p>
        <ApplyPlugins id={server.id} pending={server.pluginsPending} t={tw} />
        <section className="stack">
          <h2>{tw.installed}</h2>
          <ul className="card plugin-list">
            {server.plugins.map((wid) => {
              const title = titles.get(wid) ?? KNOWN_TMOD_TITLES[wid] ?? wid;
              return (
                <li key={wid}>
                  <span className="plugin-icon"><Puzzle size={20} aria-hidden /></span>
                  <span className="plugin-main">
                    <strong>{title}</strong>
                    <a className="small" href={workshopPage(wid)} target="_blank" rel="noreferrer">
                      {tw.onSteam} <ExternalLink size={12} aria-hidden />
                    </a>
                  </span>
                  <RemovePluginButton id={server.id} pluginId={wid} title={title} t={tw} />
                </li>
              );
            })}
            {server.plugins.length === 0 && <li className="muted">{tw.none}</li>}
          </ul>
          <p className="muted small">
            {tw.config} <Link href={`/dashboard/servers/${server.id}/files?path=tModLoader`}>{tw.openConfig}</Link>
          </p>
        </section>
        <section className="stack">
          <h2>{tw.addLink}</h2>
          <p className="muted">{tw.addLinkHint}</p>
          <AddWorkshopForm id={server.id} t={tw} placeholder={tw.linkPlaceholder} />
        </section>
        <section className="stack">
          <h2>{tw.popular}</h2>
          <ul className="card plugin-list">
            {POPULAR_TMOD_MODS.map((m) => (
              <li key={m.id}>
                <span className="plugin-icon"><Package size={20} aria-hidden /></span>
                <span className="plugin-main">
                  <a href={workshopPage(m.id)} target="_blank" rel="noreferrer">
                    <strong>{m.title}</strong>
                  </a>
                  <span className="muted small">{tw.popularHints[m.id as keyof typeof tw.popularHints]}</span>
                  {m.with.length > 0 && (
                    <span className="small">{format(tw.withMods, { list: m.with.map((w) => KNOWN_TMOD_TITLES[w] ?? w).join(", ") })}</span>
                  )}
                  {"ramGb" in m && <span className="ram-pill">{format(all.server.ramFrom, { gb: m.ramGb })}</span>}
                </span>
                <AddPluginButton id={server.id} pluginId={m.id} added={server.plugins.includes(m.id)} t={tw} />
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }

  const query = q.trim().slice(0, 100);
  // Servers on a chosen version only see what's made for it; game modes run the newest version.
  const mc = (server.kind === "vanilla" || server.kind === "halloween" || type === "mod") && server.version !== "LATEST" ? server.version : undefined;
  // What it runs, "Najnowsza" included (null: the game mode picks), for Modrinth and Hangar.
  const runs = await versionsToCheck(server.kind, server.version);
  const runsOn = runs ? downloadVersion(runs) : undefined;
  // Mod servers can also take mods from CurseForge, when it's set up.
  const cfOffered = type === "mod" && curseforgeEnabled();
  // Modrinth and CurseForge are searched together; a source button switches one off.
  const off = cfOffered ? offSource(offParam, src) : null;
  const useMr = off !== "modrinth";
  const useCf = cfOffered && off !== "cf";
  // Plugins also come from Hangar and SpigotMC; the panel downloads those itself.
  const site: PluginSite | null = type === "plugin" && (src === "hangar" || src === "spigot") ? src : null;
  const sources = type === "plugin" ? ["", "hangar", "spigot"] : [];
  const sourceNames: Record<string, string> = {
    "": all.mods.sourceModrinth,
    cf: all.mods.sourceCurseforge,
    hangar: all.plugins.sourceHangar,
    spigot: all.plugins.sourceSpigot,
  };
  const active = site ?? (useMr ? "" : "cf");
  // A Modrinth category picked from the chips over the results.
  const category = active === "" ? addonCategory(type, cat) : undefined;
  const cfIds = server.plugins.map((p) => curseforgeMod(p)?.modId).filter((m) => m !== undefined);
  const [infos, cfInfos, siteInfos, results, cfResults, siteResults, missed, jars, islandMc] = await Promise.all([
    getPluginInfos(server.plugins.filter((p) => !curseforgeMod(p) && !sitePlugin(p))),
    getCurseforgeModInfos(cfIds),
    getSitePluginInfos(server.plugins.filter((p) => sitePlugin(p))),
    site || !useMr ? null : searchAddons(type, query, { gameVersion: runsOn, loader: server.kind, category }),
    // A CurseForge file is picked for one Minecraft version, so "newest" has none.
    // (Modrinth categories don't exist there, so a picked one leaves CurseForge out.)
    useCf && mc && !category ? searchCurseforgeMods(query, { gameVersion: mc, loader: server.kind }) : null,
    site ? searchSitePlugins(site, query, site === "hangar" ? runsOn : undefined) : null,
    // A searched name that the filters hide (another version or loader, players-only) is
    // shown greyed out with why, instead of just missing from the list.
    site || !useMr ? [] : searchAddonMisses(type, query, { gameVersion: runsOn, loader: server.kind }),
    listFiles(server.id, type === "mod" ? "mods" : "plugins")
      .then((dir) => dir.entries.filter((e) => e.type === "file" && e.name.endsWith(".jar")).map((e) => e.name))
      .catch((): string[] => []),
    // An island game mode picks its version at every start; its world knows the one it ran last.
    type === "plugin" && server.kind in GAME_MODE_PLUGINS
      ? Promise.race([
          listWorlds(server.id, server.edition)
            .then(({ worlds, active }) => worlds.find((w) => w.name === active)?.savedBy)
            .catch(() => undefined),
          new Promise<undefined>((resolve) => setTimeout(resolve, 4000)),
        ])
      : undefined,
  ]);
  const found = new Set(Array.isArray(results) ? results.map((r) => r.id) : []);
  const misses = missed.filter((m) => !found.has(m.id) && !server.plugins.includes(m.id)).slice(0, 5);
  // The builds each plugin has for the version the server runs: what the image
  // installs (or the one the owner picked), shown instead of the newest
  // Minecraft the plugin supports, which read as if 26.x builds were installed.
  const builds = new Map<string, AddonBuild[] | null>();
  if (runsOn) {
    const loaders = addonLoaders(type, server.kind);
    const ids = [...new Set([...server.plugins.filter(isProjectId), ...(Array.isArray(results) ? results.map((r) => r.id) : [])])];
    const listed = await Promise.all(
      ids.map((pid) =>
        Promise.race([addonBuilds(pid, loaders, [runsOn]), new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))]).then(
          (list) => [pid, list] as const,
        ),
      ),
    );
    for (const [pid, list] of listed) builds.set(pid, list);
  }
  const pins = pinsFor(server);
  const buildLabel = (b: AddonBuild) => (b.type === "release" ? b.number : `${b.number} (${t.buildTest})`);
  const searchHref = (from: string) => `/dashboard/servers/${server.id}/plugins?${new URLSearchParams({ ...(query && { q: query }), ...(from && { src: from }) })}#szukaj`;
  const sourceHref = (o: string | null) =>
    `/dashboard/servers/${server.id}/plugins?${new URLSearchParams({ ...(query && { q: query }), ...(o && { off: o }), ...(category && o !== "modrinth" && { cat: category }) })}#szukaj`;
  const categoryHref = (c?: string) => `/dashboard/servers/${server.id}/plugins?${new URLSearchParams({ ...(c && { cat: c }) })}#szukaj`;

  const kind = isServerKind(server.kind) ? server.kind : "vanilla";
  const included = GAME_MODE_PLUGINS[kind] ?? [];
  const onServer = included.length + server.plugins.length;
  const numbers = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const sets = type === "plugin" ? PLUGIN_SETS.filter((set) => setFits(set, kind)) : [];
  const loader = LOADER_NAMES[server.kind] ?? server.kind;
  // "Fabric 26.3", for the window about a mod a library is missing for.
  const mcLabel = `${loader} ${runsOn ?? server.version}`;
  const forPlayers = <span className="chip small-chip">{all.mods.forPlayers}</span>;
  // Names for plugins from the sets, in case Modrinth doesn't answer.
  const knownTitle = (pid: string) =>
    pid === VOICE_CHAT.id ? VOICE_CHAT.title : pid === BLUEMAP.id ? BLUEMAP.title : (Object.values(KNOWN_PLUGINS).find((p) => p.id === pid)?.title ?? (pid === FABRIC_API ? "Fabric API" : undefined));
  const nameOf = (pid: string) => infos.get(pid)?.title ?? siteInfos.get(pid)?.title ?? cfInfos.get(curseforgeMod(pid)?.modId ?? -1)?.title ?? knownTitle(pid);
  // Files in the folder that the panel's list doesn't explain: uploaded by hand, or brought by another plugin.
  const jarFolder = type === "mod" ? "mods" : "plugins";
  const known = [...included.map((p) => p.title), ...server.plugins.map(nameOf)].filter((n) => n !== undefined).map(plainName).filter((n) => n.length > 2);
  const byHand = jars.filter((file) => !known.some((n) => plainName(file).includes(n)));
  const names = [...included.map((p) => p.title), ...server.plugins.map((p) => nameOf(p) ?? p), ...byHand];
  const installedNames = names.slice(0, 4).join(", ") + (names.length > 4 ? "…" : "");
  // Opened by itself when something on it needs attention.
  const broken = server.plugins.some((p) => {
    const v = infos.get(p)?.gameVersions;
    return !!v && (runs ? !runs.some((r) => v.includes(r)) : !!islandMc && islandBuild(p, v, islandMc) === "skipped");
  });
  const voice = voiceAddress(server);
  const tv = all.voice;
  const webMap = webMapAddress(server);
  const tm = all.webMap;

  return (
    <div className="stack">
      <PanelTitle page="plugins">{t.title}</PanelTitle>
      <UndoNotice server={server} all={all} locale={locale} owner={allows(access, "owner")} />
      {type === "mod" && (
        <p className="notice">
          {format(all.mods.noPlugins, { loader })}{" "}
          <Link href={`/dashboard/servers/${server.id}/type`}>{all.mods.noPluginsSwitch}</Link>
        </p>
      )}
      <ApplyPlugins id={server.id} pending={server.pluginsPending} t={t} />

      {/* What's on the server comes first, folded to one line so the search stays in sight. */}
      <details className="fold installed-fold" id="na-serwerze" open={broken}>
        <summary>
          {format(t.onServerCount, { n: onServer + byHand.length })} <span className="fold-extra">{installedNames}</span>
        </summary>
        <div className="fold-body stack">
        <ul className="card plugin-list">
          {included.map((p) => (
            <li key={p.slug}>
              <span className="plugin-icon"><Puzzle size={20} aria-hidden /></span>
              <span className="plugin-main">
                <strong>{p.title}</strong>
                <span className="muted small">{format(t.included, { kind: all.server.kinds[kind] })}</span>
              </span>
            </li>
          ))}
          {server.plugins.map((pid) => {
            const fromSite = sitePlugin(pid);
            if (fromSite) {
              const p = siteInfos.get(pid);
              const title = p?.title ?? `${sourceNames[fromSite.site]} ${fromSite.ref}`;
              return (
                <li key={pid}>
                  <PluginIcon src={p?.icon} />
                  <span className="plugin-main">
                    <strong>{title}</strong>
                    {p && (
                      <a className="small" href={p.page} target="_blank" rel="noreferrer">
                        {sourceNames[fromSite.site]} <ExternalLink size={12} aria-hidden />
                      </a>
                    )}
                  </span>
                  <RemovePluginButton id={server.id} pluginId={pid} title={title} t={t} />
                </li>
              );
            }
            const cf = curseforgeMod(pid);
            if (cf) {
              const m = cfInfos.get(cf.modId);
              const title = m?.title ?? `CurseForge ${cf.modId}`;
              return (
                <li key={pid}>
                  <PluginIcon src={m?.icon} />
                  <span className="plugin-main">
                    <strong>{title}</strong>
                    {m && (
                      <a className="small" href={curseforgeModPage(m.slug)} target="_blank" rel="noreferrer">
                        {all.mods.onCurseforge} <ExternalLink size={12} aria-hidden />
                      </a>
                    )}
                  </span>
                  <RemovePluginButton id={server.id} pluginId={pid} title={title} t={t} />
                </li>
              );
            }
            const p = infos.get(pid);
            const title = p?.title ?? knownTitle(pid) ?? pid;
            const island = islandMc && p?.gameVersions ? islandBuild(pid, p.gameVersions, islandMc) : null;
            return (
              <li key={pid}>
                <PluginIcon src={p?.icon} />
                <span className="plugin-main">
                  <span>
                    <strong>{title}</strong> {p?.forPlayers && forPlayers}
                  </span>
                  {runs && runsOn && p?.gameVersions && !runs.some((v) => p.gameVersions!.includes(v)) && (
                    <span className="error small">{format(all.plugins.noBuild, { version: runsOn })}</span>
                  )}
                  {island === "skipped" && <span className="error small">{format(all.plugins.noBuild, { version: islandMc! })}</span>}
                  {island && island !== "skipped" && <span className="muted small">{format(all.plugins.familyBuild, { version: islandMc!, family: island })}</span>}
                  {runsOn && <InstalledBuild id={server.id} pid={pid} list={builds.get(pid)} pin={pins[pid]} mc={runsOn} type={type} t={t} label={buildLabel} />}
                  {p && (
                    <a className="small" href={pluginPage(p.slug, type)} target="_blank" rel="noreferrer">
                      {t.onModrinth} <ExternalLink size={12} aria-hidden />
                    </a>
                  )}
                </span>
                <RemovePluginButton id={server.id} pluginId={pid} title={title} t={t} />
              </li>
            );
          })}
          {byHand.map((file) => (
            <li key={file}>
              <span className="plugin-icon"><Puzzle size={20} aria-hidden /></span>
              <span className="plugin-main">
                <strong>{file}</strong>
                <span className="muted small">{t.byHand}</span>
              </span>
              {allows(access, "files") && (
                <Link className="button secondary small" href={`/dashboard/servers/${server.id}/files?path=${jarFolder}`}>{t.inFiles}</Link>
              )}
            </li>
          ))}
          {onServer + byHand.length === 0 && <li className="muted">{t.none}</li>}
        </ul>
        {/* How adding works, under the list: the search comes first on a phone. */}
        <p className="muted small">
          {type === "mod" ? format(all.mods.introMods, { loader, version: shownVersion(server.version, all.settings.latest, server.version === "LATEST" ? runsOn : undefined) }) : t.intro}
        </p>
        <p className="muted small">
          {t.config} <Link href={`/dashboard/servers/${server.id}/files?path=${type === "mod" ? "config" : "plugins"}`}>{t.openConfig}</Link>
        </p>
        </div>
      </details>

      <section className="stack" id="szukaj">
        {type === "mod" && (
          <p className="small">
            <a href="#dla-graczy">{all.playerMods.title}</a>
          </p>
        )}
        <SearchArea>
          {cfOffered && <SourceToggles off={off} href={sourceHref} label={t.search} />}
          {sources.length > 0 && (
            <nav className="tabs">
              {sources.map((from) => (
                <SearchLink key={from} className={from === active ? "active" : undefined} href={searchHref(from)}>
                  {sourceNames[from]}
                </SearchLink>
              ))}
            </nav>
          )}
          <SearchForm
            action={`/dashboard/servers/${server.id}/plugins`}
            params={{ src: site ?? undefined, off: off ?? undefined, cat: category }}
            query={query}
            placeholder={t.searchPlaceholder}
            label={t.search}
            button={t.searchButton}
          />
          {active === "" && (
            <nav className="category-chips" aria-label={t.search}>
              <SearchLink className={category ? "chip" : "chip active"} href={categoryHref()} aria-current={category ? undefined : "true"}>
                {t.categoryAll}
              </SearchLink>
              {ADDON_CATEGORIES[type].map((c) => (
                <SearchLink key={c} className={c === category ? "chip active" : "chip"} href={categoryHref(c)} aria-current={c === category ? "true" : undefined}>
                  {t.categories[c]}
                </SearchLink>
              ))}
            </nav>
          )}
          <SearchResults>
            <p className="muted small">
              {query ? format(t.results, { q: query }) : category ? format(t.categoryHits, { category: t.categories[category] }) : t.popular}
              {type === "mod" && ` · ${loader}`}
              {(useMr ? runsOn : mc) && site !== "spigot" && ` · ${format(t.forVersion, { mc: (useMr ? runsOn : mc)! })}`}
            </p>
            {site ? (
              <>
                <p className="muted small">{site === "hangar" ? t.hangarIntro : t.spigotIntro}</p>
                {siteResults === "siteUnavailable" ? (
                  <p className="notice warn">{t.errors.siteUnavailable}</p>
                ) : !siteResults || siteResults.length === 0 ? (
                  <p className="muted">{t.noResults}</p>
                ) : (
                  <ul className="card plugin-list">
                    {siteResults.map((p) => (
                      <li key={p.entry}>
                        <PluginIcon src={p.icon} />
                        <span className="plugin-main">
                          <a href={p.page} target="_blank" rel="noreferrer">
                            <strong>{p.title}</strong>
                          </a>
                          <span className="muted small">{p.description}</span>
                          <span className="muted small">
                            {format(t.downloads, { n: numbers.format(p.downloads) })}
                            {p.newestVersion && ` · ${format(t.upTo, { version: p.newestVersion })}`}
                          </span>
                          {p.blocked && <span className="small">{t.siteBlockedNote}</span>}
                        </span>
                        {!p.blocked && <AddPluginButton id={server.id} pluginId={p.entry} added={server.plugins.includes(p.entry)} t={t} alphaT={all.server.alphaMods} libsT={all.server.missingLibs} mcLabel={mcLabel} />}
                      </li>
                    ))}
                  </ul>
                )}
                <h3>{t.siteAddLink}</h3>
                <AddWorkshopForm id={server.id} t={t} placeholder={site === "hangar" ? t.hangarLinkPlaceholder : t.spigotLinkPlaceholder} site="site" />
                <p className="muted small">
                  {t.otherSites} <Link href={`/dashboard/servers/${server.id}/files?path=plugins`}>{t.openConfig}</Link>
                </p>
              </>
            ) : (
              (() => {
                // Modrinth's hits and CurseForge's as one list, taking turns; a mod on both is listed from Modrinth.
                const mrList = Array.isArray(results) ? results : [];
                const mrNames = new Set(mrList.map((p) => sameName(p.title)));
                const cfList = Array.isArray(cfResults) ? cfResults.filter((m) => !mrNames.has(sameName(m.title))) : [];
                const mrItems = mrList.map((p) => (
                  <li key={p.id}>
                    <PluginIcon src={p.icon} />
                    <span className="plugin-main">
                      <span>
                        <a href={pluginPage(p.slug, type)} target="_blank" rel="noreferrer">
                          <strong>{p.title}</strong>
                        </a>{" "}
                        {p.forPlayers && forPlayers}
                      </span>
                      <span className="muted small">{p.description}</span>
                      <span className="muted small">
                        {format(t.downloads, { n: numbers.format(p.downloads) })}
                        {runsOn
                          ? ` · ${hitBuildText(builds.get(p.id), type, runsOn, t)}`
                          : p.newestVersion && ` · ${format(t.upTo, { version: p.newestVersion })}`}
                        {cfOffered && (
                          <>
                            {" · "}
                            <SourceTag source="modrinth" />
                          </>
                        )}
                      </span>
                    </span>
                    <AddPluginButton id={server.id} pluginId={p.id} added={server.plugins.includes(p.id)} t={t} alphaT={all.server.alphaMods} libsT={all.server.missingLibs} mcLabel={mcLabel} />
                  </li>
                ));
                const cfItems = cfList.map((m) => (
                  <li key={`cf${m.modId}`}>
                    <PluginIcon src={m.icon} />
                    <span className="plugin-main">
                      <a href={curseforgeModPage(m.slug)} target="_blank" rel="noreferrer">
                        <strong>{m.title}</strong>
                      </a>
                      <span className="muted small">{m.description}</span>
                      <span className="muted small">
                        {format(t.downloads, { n: numbers.format(m.downloads) })} · <SourceTag source="cf" />
                      </span>
                      {m.blocked && <span className="small">{all.mods.cfBlockedNote}</span>}
                    </span>
                    {!m.blocked && <AddPluginButton id={server.id} pluginId={`cf:${m.modId}`} added={hasCurseforgeMod(server.plugins, m.modId)} t={t} alphaT={all.server.alphaMods} libsT={all.server.missingLibs} mcLabel={mcLabel} />}
                  </li>
                ));
                const items = interleave(mrItems, cfItems);
                return (
                  <>
                    {results === "modrinthUnavailable" && <p className="notice warn">{t.errors.modrinthUnavailable}</p>}
                    {cfResults === "curseforgeUnavailable" && <p className="notice warn">{all.mods.errors.curseforgeUnavailable}</p>}
                    {useCf && !mc && !category && <p className="notice">{all.mods.errors.cfNeedsVersion}</p>}
                    {items.length === 0 && misses.length === 0 && results !== "modrinthUnavailable" && cfResults !== "curseforgeUnavailable" && (
                      <p className="muted">{t.noResults}</p>
                    )}
                    {items.length > 0 && <ul className="card plugin-list">{items}</ul>}
                    {misses.length > 0 && (
                      <Misses
                        misses={misses}
                        type={type}
                        mc={runsOn}
                        loader={loader}
                        serverId={server.id}
                        versionPicked={server.kind === "vanilla" || server.kind === "halloween" || type === "mod"}
                        t={t}
                      />
                    )}
                    {useCf && (
                      <>
                        <h3>{all.mods.cfAddLink}</h3>
                        <AddWorkshopForm id={server.id} t={t} placeholder={all.mods.cfLinkPlaceholder} site="curseforge" />
                      </>
                    )}
                  </>
                );
              })()
            )}
          </SearchResults>
        </SearchArea>
      </section>


      {type === "mod" && <PlayerMods server={server} />}

      {allows(access, "files") && canChangeFiles(server) && (
        <JarUpload
          id={server.id}
          folder={type === "mod" ? "mods" : "plugins"}
          intro={type === "mod" ? format(all.mods.jarIntro, { loader, version: runsOn ?? server.version }) : all.plugins.jarIntro}
          t={t}
        />
      )}

      {voice && (
        <section className="stack">
          <h2>{tv.title}</h2>
          <ul className="card plugin-list">
            <li>
              <span className="plugin-icon"><Mic size={20} aria-hidden /></span>
              <span className="plugin-main">
                <span>
                  <a href={pluginPage(VOICE_CHAT.slug, type)} target="_blank" rel="noreferrer">
                    <strong>{VOICE_CHAT.title}</strong>
                  </a>{" "}
                  {forPlayers}
                </span>
                <span className="muted small">{tv.intro}</span>
                {tv.steps.map((step, i) => (
                  <span key={step} className="small">
                    {i + 1}. {step}
                  </span>
                ))}
              </span>
              <AddPluginButton id={server.id} pluginId={VOICE_CHAT.id} added={server.plugins.includes(VOICE_CHAT.id)} t={t} alphaT={all.server.alphaMods} libsT={all.server.missingLibs} mcLabel={mcLabel} />
            </li>
          </ul>
          <div className="address-card">
            <div>
              <p className="address-label">{tv.address}</p>
              <span className="address-value">
                {voice.host} <span className="muted">· {all.server.port}</span> {voice.port}
              </span>
            </div>
            <CopyButton text={`${voice.host}:${voice.port}`} label={all.server.copy} copiedLabel={all.server.copied} />
          </div>
          <p className="muted small">
            {tv.addressHint} {tv.oldServer}
          </p>
        </section>
      )}

      {webMap && (
        <section className="stack">
          <h2>{tm.title}</h2>
          <ul className="card plugin-list">
            <li>
              <span className="plugin-icon"><MapIcon size={20} aria-hidden /></span>
              <span className="plugin-main">
                <a href={pluginPage(BLUEMAP.slug, type)} target="_blank" rel="noreferrer">
                  <strong>{BLUEMAP.title}</strong>
                </a>
                <span className="muted small">{tm.intro}</span>
                {tm.steps.map((step, i) => (
                  <span key={step} className="small">
                    {i + 1}. {step}
                  </span>
                ))}
              </span>
              <AddPluginButton id={server.id} pluginId={BLUEMAP.id} added={server.plugins.includes(BLUEMAP.id)} t={t} alphaT={all.server.alphaMods} libsT={all.server.missingLibs} mcLabel={mcLabel} />
            </li>
          </ul>
          <div className="address-card">
            <div>
              <p className="address-label">{tm.address}</p>
              <a className="address-value" href={webMap.url} target="_blank" rel="noreferrer">
                {webMap.host}:{webMap.port}
              </a>
            </div>
            <CopyButton text={webMap.url} label={all.server.copy} copiedLabel={all.server.copied} />
          </div>
          <p className="muted small">
            {tm.addressHint} {tm.oldServer}
          </p>
        </section>
      )}

      {sets.length > 0 && (
        <section className="stack">
          <h2>{t.sets}</h2>
          <p className="muted">{t.setsIntro}</p>
          <ul className="card plugin-list">
            {sets.map((set) => (
              <li key={set.id}>
                <span className="plugin-icon"><Package size={20} aria-hidden /></span>
                <span className="plugin-main">
                  <strong>{t.setNames[set.id]}</strong>
                  <span className="muted small">{t.setHints[set.id]}</span>
                  <span className="small">{set.plugins.map((p) => KNOWN_PLUGINS[p].title).join(" · ")}</span>
                </span>
                <AddSetButton
                  id={server.id}
                  setId={set.id}
                  added={pluginIds(set.plugins).every((p) => server.plugins.includes(p))}
                  t={t}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

    </div>
  );
}

function PluginIcon({ src }: { src?: string }) {
  return (
    <span className="plugin-icon">
      {/* eslint-disable-next-line @next/next/no-img-element -- small icons through /api/plugin-icon */}
      {src ? <img src={src} alt="" width={40} height={40} loading="lazy" referrerPolicy="no-referrer" /> : <Puzzle size={20} aria-hidden />}
    </span>
  );
}

type PluginTexts = Messages["plugins"];

/** Search hits the server can't take, greyed out, each saying why and what would fix it. */
function Misses({
  misses,
  type,
  mc,
  loader,
  serverId,
  versionPicked,
  t,
}: {
  misses: MissHit[];
  type: "plugin" | "mod";
  mc?: string;
  loader: string;
  serverId: string;
  // The owner picks the server's version in Settings (game modes run their own).
  versionPicked: boolean;
  t: PluginTexts;
}) {
  const why = (m: MissHit) => {
    const r = m.reason;
    if (r.kind === "client") return t.missClient;
    if (r.kind === "loader") {
      const names = r.loaders.map((l) => LOADER_NAMES[l] ?? l.charAt(0).toUpperCase() + l.slice(1)).join(", ");
      return names ? format(t.missLoader, { loaders: names, loader }) : t.missLoaderNone;
    }
    if (r.below && r.above) return format(t.missGap, { mc: mc ?? "", below: r.below, above: r.above });
    return r.versions.length ? format(t.missVersion, { span: versionSpan(r.versions), mc: mc ?? "" }) : format(t.missVersionNone, { mc: mc ?? "" });
  };
  return (
    <>
      <h3 className="miss-title">{t.missTitle}</h3>
      <ul className="card plugin-list miss-list">
        {misses.map((m) => {
          const text = why(m);
          return (
            <li key={m.id}>
              <PluginIcon src={m.icon} />
              <span className="plugin-main">
                <a href={pluginPage(m.slug, type)} target="_blank" rel="noreferrer">
                  <strong>{m.title}</strong>
                </a>
                <span className="miss-why small">{text}</span>
                {m.reason.kind === "version" && versionPicked && (
                  <Link className="small" href={`/dashboard/servers/${serverId}/settings`}>
                    {t.missFixVersion}
                  </Link>
                )}
                {m.reason.kind === "loader" && type === "mod" && (
                  <Link className="small" href={`/dashboard/servers/${serverId}/type`}>
                    {t.missFixType}
                  </Link>
                )}
              </span>
              <span className="plugin-action">
                <button className="secondary small" disabled title={text} aria-label={`${m.title}: ${text}`}>
                  <Ban size={15} aria-hidden /> {t.missButton}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** What a search result installs on the server's version. */
function hitBuildText(list: AddonBuild[] | null | undefined, type: "plugin" | "mod", mc: string, t: PluginTexts) {
  const auto = list && autoBuild(list, type);
  return auto ? format(t.buildFor, { version: auto.number, mc }) : format(t.worksOn, { mc });
}

/** Which build of an added plugin the server installs, and a picker for another one made for its version. */
function InstalledBuild({
  id,
  pid,
  list,
  pin,
  mc,
  type,
  t,
  label,
}: {
  id: string;
  pid: string;
  list: AddonBuild[] | null | undefined;
  pin?: string;
  mc: string;
  type: "plugin" | "mod";
  t: PluginTexts;
  label: (b: AddonBuild) => string;
}) {
  if (!list || list.length === 0) return null;
  const auto = autoBuild(list, type);
  const pinned = pin ? list.find((b) => b.id === pin) : undefined;
  const shown = pinned ?? (pin ? undefined : auto);
  return (
    <>
      {pin && !pinned ? (
        <span className="error small">{format(t.buildStale, { mc })}</span>
      ) : shown ? (
        <span className="small">
          {format(t.buildInstalls, { version: shown.number, mc })} · {pinned ? t.buildPicked : t.buildNewest}
        </span>
      ) : (
        <span className="error small">{format(t.buildNoRelease, { mc })}</span>
      )}
      <PluginVersionPicker
        id={id}
        pluginId={pid}
        picked={pinned ? pinned.id : ""}
        options={list.slice(0, 40).map((b) => ({ id: b.id, label: label(b) }))}
        autoLabel={auto ? format(t.buildAuto, { version: auto.number }) : t.buildAutoNone}
        t={t}
      />
    </>
  );
}
