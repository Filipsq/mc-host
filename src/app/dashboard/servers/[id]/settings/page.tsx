import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { allows, getServerAccess } from "@/lib/access";
import { LOGIN_MODS, canCrossplay, canRunNonPremium, loginLoader, ourLoginRuns } from "@/lib/plugins";
import { canHubLink } from "@/lib/hubLink";
import { bedrockHost, DELETE_UNDO_DAYS, deletesLater } from "@/lib/servers";
import { maxPlayersFor, serverPlayerLimit, viewDistanceDefault, viewDistanceMax } from "@/lib/settings";
import { planById } from "@/lib/plans";
import { LOADER_NAMES, forgeLoader, isModLoader } from "@/lib/modpacks";
import { loaderBuilds, pickableLoader, pinnedLoader } from "@/lib/loaderVersions";
import { detectVersions } from "@/lib/playerMods";
import { kindLabel, shownVersion } from "@/lib/serverType";
import { latestVersionNumber, offeredVersions } from "@/lib/addonVersions";
import { format } from "@/i18n/messages";
import { isWorldDifficulty, isWorldSize } from "@/lib/terraria";
import PanelTitle from "../PanelTitle";
import IconForm from "./IconForm";
import LoaderVersion from "./LoaderVersion";
import ReinstallLoader from "./ReinstallLoader";
import NameForm from "./NameForm";
import SettingsForm from "./SettingsForm";
import TerrariaSettingsForm from "./TerrariaSettingsForm";
import ValheimSettingsForm from "./ValheimSettingsForm";
import DeleteServer from "../DeleteServer";
import UndoNotice from "../undo/UndoNotice";
import { panelTitle } from "@/lib/panelTitle";

export const generateMetadata = panelTitle((t) => t.settings.title);

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ loader?: string }> }) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const { id } = await params;
  const access = await getServerAccess(id, session.user.id);
  if (!access || !allows(access, "settings")) notFound();
  const { server } = access;
  const [t, { locale }] = await Promise.all([getMessages(), getPreferences()]);
  const later = deletesLater(server);
  // Deleting lives here, at the bottom of the settings, not on the overview: a
  // rare and final step doesn't need to sit on the first page of the panel.
  const danger = allows(access, "owner") && (
    <section className="card danger-zone row" id="usun">
      <span>
        <strong>{t.panel.danger}</strong>
        <span className="disk-line muted small">{later ? format(t.panel.dangerTextPaid, { n: DELETE_UNDO_DAYS }) : t.panel.dangerText}</span>
      </span>
      {!server.deleteAt && (
        <DeleteServer
          id={server.id}
          name={server.name}
          text={later ? format(t.server.deleting.textPaid, { n: DELETE_UNDO_DAYS }) : t.server.deleting.text}
          paid={
            later && server.paidUntil && server.paidUntil > new Date()
              ? format(t.server.deleting.paid, { date: server.paidUntil.toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }) })
              : undefined
          }
          filesHref={server.status === "AWAITING_PAYMENT" ? undefined : `/dashboard/servers/${server.id}/files`}
          t={t.server.deleting}
        />
      )}
    </section>
  );

  if (server.edition === "VALHEIM") {
    return (
      <div className="wide-form stack">
        <PanelTitle page="settings">{t.settings.title}</PanelTitle>
        <ValheimSettingsForm
          serverId={server.id}
          initial={{ password: server.serverPassword ?? "", preset: server.difficulty }}
          t={t.settings}
          valheim={t.otherGames.valheim}
        />
        {danger}
      </div>
    );
  }
  if (server.edition === "HYTALE") {
    return (
      <div className="wide-form stack">
        <PanelTitle page="settings">{t.settings.title}</PanelTitle>
        <p className="notice">{t.otherGames.hytale.settingsNote}</p>
        {danger}
      </div>
    );
  }

  if (server.edition === "TERRARIA") {
    const tt = t.terraria;
    const world = format(tt.world, {
      size: isWorldSize(server.levelType) ? tt.sizes[server.levelType] : "",
      difficulty: isWorldDifficulty(server.difficulty) ? tt.difficulties[server.difficulty] : "",
    });
    return (
      <div className="wide-form stack">
        <PanelTitle page="settings">{t.settings.title}</PanelTitle>
        <TerrariaSettingsForm
          serverId={server.id}
          name={server.name}
          world={world}
          initial={{ motd: server.motd, password: server.serverPassword ?? "" }}
          t={t.settings}
          terraria={tt}
        />
        {danger}
      </div>
    );
  }

  // Keep a version that's no longer offered selectable, so saving doesn't change it.
  const offered = await offeredVersions(server.kind);
  const versions = offered.includes(server.version) ? offered : [server.version, ...offered];
  // The number "Najnowsza" stands for right now, so the owner sees which version it is.
  const latest = versions.includes("LATEST") ? await latestVersionNumber(server.kind) : undefined;
  const loader = pickableLoader(server);
  const picked = pinnedLoader(server);
  const [builds, installed] = loader
    ? await Promise.all([
        loaderBuilds(server),
        // Shown beside the pick, so the owner sees when the server doesn't run it. Only a line of text: it never holds the page up for long.
        Promise.race([detectVersions(server, { installed: true }).catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))]),
      ])
    : [[], null];
  // Game modes and mod packs decide the version themselves.
  const versionNote =
    server.kind === "modpack"
      ? format(t.settings.versionModpack, {
          mc: server.version,
          title: server.modpackTitle ?? server.modpack ?? "",
          version: server.modpackVersion ?? "",
        }) + (loader ? "" : ` ${t.settings.loaderVersion.packDecides}`)
      : server.kind === "skyblock" || server.kind === "oneblock"
        ? format(t.settings.versionGameMode, { kind: t.server.kinds[server.kind] })
        : undefined;

  return (
    <div className="wide-form stack">
      <PanelTitle page="settings">{t.settings.title}</PanelTitle>
      <UndoNotice server={server} all={t} locale={locale} owner={allows(access, "owner")} />
      {server.edition === "JAVA" && allows(access, "owner") && (
        <div className="card row">
          <span className="stack-tight">
            <span>
              <strong>{t.serverType.title}</strong> <span className="muted">· {kindLabel(server, t, latest)}</span>
            </span>
            <span className="muted small">{t.serverType.cardText}</span>
          </span>
          <Link className="button secondary" href={`/dashboard/servers/${server.id}/type`}>
            {t.serverType.change}
          </Link>
        </div>
      )}
      <SettingsForm
        serverId={server.id}
        edition={server.edition}
        name={server.name}
        versions={versions}
        latestLabel={shownVersion("LATEST", t.settings.latest, latest)}
        versionNote={versionNote}
        modLoader={isModLoader(server.kind)}
        versionHint={isModLoader(server.kind) ? `${t.settings.versionHint} ${t.settings.versionMods}` : undefined}
        playerLimit={serverPlayerLimit(server, planById(server.plan))}
        viewDistance={{ max: viewDistanceMax(server.plan), def: viewDistanceDefault(server.plan) }}
        nonPremium={
          server.edition === "JAVA"
            ? {
                offered: canRunNonPremium(server),
                on: !server.onlineMode,
                ownLogin: server.ownLogin || !ourLoginRuns(server),
                loginHint:
                  server.kind === "modpack" ? t.settings.loginHintPack : loginLoader(server) ? format(t.settings.loginHintMods, { mod: LOGIN_MODS[loginLoader(server)!].title }) : t.settings.loginHintPlugins,
              }
            : undefined
        }
        crossplay={
          server.edition === "JAVA"
            ? { offered: canCrossplay(server), on: server.crossplay, host: bedrockHost(server), port: server.port ?? 0 }
            : undefined
        }
        hubLink={server.edition === "JAVA" ? { offered: canHubLink(server), on: server.hubLink } : undefined}
        alphaMods={isModLoader(server.kind) ? server.alphaMods : undefined}
        initial={{
          version: server.version,
          gameMode: server.gameMode,
          difficulty: server.difficulty,
          motd: server.motd,
          pvp: server.pvp,
          maxPlayers: maxPlayersFor(server, planById(server.plan)) || serverPlayerLimit(server, planById(server.plan)),
          allowFlight: server.allowFlight,
          hardcore: server.hardcore,
          commandBlocks: server.commandBlocks,
          allowNether: server.allowNether,
          allowEnd: server.allowEnd,
          forceGamemode: server.forceGamemode,
          spawnMonsters: server.spawnMonsters,
          spawnProtection: server.spawnProtection,
          viewDistance: Math.min(server.viewDistance ?? viewDistanceDefault(server.plan), viewDistanceMax(server.plan)),
          whitelist: server.whitelist,
          players: server.whitelistPlayers.join("\n"),
        }}
        t={t.settings}
      />
      {loader && (
        <LoaderVersion
          serverId={server.id}
          loader={LOADER_NAMES[loader]}
          builds={builds}
          picked={picked ?? ""}
          installed={installed?.loaderVersion}
          pack={server.kind === "modpack"}
          saved={(await searchParams).loader === "saved"}
          t={t.settings.loaderVersion}
        />
      )}
      {server.edition === "JAVA" && <IconForm serverId={server.id} t={t.settings} />}
      {access.role !== "friend" && (
        <NameForm
          key={server.name} // renamed at the top of the panel: this form must not bring the old name back
          serverId={server.id}
          name={server.name}
          subdomain={server.edition === "JAVA" ? (server.subdomain ?? "") : null}
          domain={process.env.GAME_DOMAIN ?? "mchosting.pl"}
          t={t.settings.rename}
        />
      )}
      {forgeLoader(server) && (
        <ReinstallLoader serverId={server.id} loader={forgeLoader(server) === "neoforge" ? "NeoForge" : "Forge"} t={t.settings.reinstallLoader} />
      )}
      {danger}
    </div>
  );
}
