import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { getServerFor } from "@/lib/access";
import { getPackArt } from "@/lib/modrinth";
import { curseforgeEnabled, curseforgePackOptions } from "@/lib/curseforge";
import { CURATED_PACKS, isModLoader } from "@/lib/modpacks";
import { plans } from "@/lib/plans";
import { supportsPlugins } from "@/lib/plugins";
import { onHost } from "@/lib/servers";
import { kindLabel, typeOfKind, usesMods } from "@/lib/serverType";
import { latestVersionNumber } from "@/lib/addonVersions";
import { LOADER_VERSIONS } from "@/lib/settings";
import PanelTitle from "../PanelTitle";
import TypeForm from "../type/TypeForm";
import UploadPack from "../type/UploadPack";
import UpdatePack from "./UpdatePack";
import { panelTitle } from "@/lib/panelTitle";

type Props = { params: Promise<{ id: string }> };

export const generateMetadata = panelTitle((t) => t.modpackPage.nav);

// A shortcut in the server menu: the same switch as Settings > Server type,
// already set to a modpack, so nobody has to know it's hidden there.
export default async function ModpackPage({ params }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const { id } = await params;
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server || server.edition !== "JAVA") notFound();
  const [t, { locale }, packArt, cfPacks, latest] = await Promise.all([
    getMessages(),
    getPreferences(),
    getPackArt(CURATED_PACKS.map((p) => p.slug)),
    curseforgeEnabled() ? curseforgePackOptions() : [],
    server.version === "LATEST" ? latestVersionNumber(server.kind) : undefined,
  ]);

  return (
    <div className="wide-form stack">
      <header className="stack-tight">
        <PanelTitle page="modpack">{t.modpackPage.title}</PanelTitle>
        <p className="muted">
          {t.serverType.title}: <strong>{kindLabel(server, t, latest)}</strong>
        </p>
        <p className="muted">{t.modpackPage.intro}</p>
      </header>
      {onHost(server) && server.kind === "modpack" && server.modpack && (
        <UpdatePack
          id={server.id}
          title={server.modpackTitle ?? server.modpack}
          version={server.modpackVersion ?? ""}
          link={server.modpackSource?.startsWith("curseforge") ? `https://www.curseforge.com/minecraft/modpacks/${server.modpack}/files` : undefined}
          t={t.modpackPage.update}
        />
      )}
      {onHost(server) ? (
        <TypeForm
          id={server.id}
          current={{
            type: typeOfKind(server.kind),
            loader: isModLoader(server.kind) ? server.kind : undefined,
            version: server.version,
            pack: server.modpack ?? undefined,
          }}
          plan={server.plan}
          planNames={t.plans}
          planRam={Object.fromEntries(plans.map((p) => [p.id, p.ramGb])) as Record<(typeof plans)[number]["id"], number>}
          packIcons={Object.fromEntries(CURATED_PACKS.map((p) => [p.slug, packArt.get(p.slug)?.icon]))}
          locale={locale}
          notes={{ backup: plans.find((p) => p.id === server.plan)!.backupsKept > 0, modsMoved: usesMods(server.kind), plugins: supportsPlugins(server) && server.plugins.length > 0 }}
          curseforge={curseforgeEnabled()}
          cfPacks={cfPacks}
          pickedMods={[]}
          loaderVersions={LOADER_VERSIONS} // not asked here: only the pack is picked
          t={t.serverType}
          server={t.server}
          modpackOnly={{ submit: t.modpackPage.submit, submitting: t.modpackPage.submitting }}
        />
      ) : (
        <p className="notice">{t.serverType.errors.notOnHost}</p>
      )}
      {onHost(server) && curseforgeEnabled() && <UploadPack id={server.id} t={t.serverType} server={t.server} currentPack={server.kind === "modpack" && server.modpackSource?.startsWith("curseforge") ? (server.modpack ?? undefined) : undefined} />}
      <p className="muted small">
        <Link href={`/dashboard/servers/${server.id}/type`}>{t.modpackPage.otherTypes}</Link>
      </p>
    </div>
  );
}
