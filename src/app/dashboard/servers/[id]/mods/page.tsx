import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { getServerFor } from "@/lib/access";
import { searchAddons } from "@/lib/modrinth";
import { curseforgeEnabled, searchCurseforgeMods } from "@/lib/curseforge";
import { MOD_DEFAULT_VERSION } from "@/lib/settings";
import { offersModPicker } from "@/lib/plugins";
import { planAtLeast, planForRam } from "@/lib/modpacks";
import { gameById } from "@/lib/games";
import PanelTitle from "../PanelTitle";
import ModPicker, { type PickerHit } from "./ModPicker";
import { SourceToggles, interleave, offSource, sameName } from "@/components/ModSources";
import PackMods from "./PackMods";
import { SearchArea, SearchForm, SearchResults } from "@/components/LiveSearch";
import { panelTitle } from "@/lib/panelTitle";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; src?: string; off?: string }> };

export const generateMetadata = panelTitle((t) => t.mods.title);

/**
 * Mods on a plain server, which can't run them: the owner picks them here,
 * and the end of the list says the server has to switch to Fabric (a mod
 * server has its mods under the Plugins page's path instead). On a mod pack
 * it lists the pack's mods (PackMods).
 */
export default async function ModsPage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, { q = "", src, off: offParam }] = await Promise.all([params, searchParams]);
  const server = await getServerFor(id, session.user.id, "plugins");
  if (!server) notFound();
  if (server.edition === "JAVA" && server.kind === "modpack") return <PackMods server={server} q={q} />;
  if (!offersModPicker(server)) redirect(`/dashboard/servers/${id}/plugins`);
  const [all, { locale }] = await Promise.all([getMessages(), getPreferences()]);
  const t = all.modsOnPlain;
  const query = q.trim().slice(0, 100);
  const mc = server.version !== "LATEST" ? server.version : undefined;
  // CurseForge too, when it's set up: both searched at once unless one is switched off.
  // Its files are made for one Minecraft version, so it searches the version the
  // switch to Fabric suggests (the type page's default).
  const cfOffered = curseforgeEnabled();
  const off = cfOffered ? offSource(offParam, src) : "cf";
  const [mr, cf] = await Promise.all([
    off === "modrinth" ? null : searchAddons("mod", query, { gameVersion: mc, loader: "fabric" }),
    off === "cf" ? null : searchCurseforgeMods(query, { gameVersion: MOD_DEFAULT_VERSION, loader: "fabric" }),
  ]);
  const mrHits: PickerHit[] = Array.isArray(mr) ? mr.map((h) => ({ ...h, source: "modrinth" as const })) : [];
  // The same mod on both sites is listed once, from Modrinth.
  const mrNames = new Set(mrHits.map((h) => sameName(h.title)));
  const cfHits: PickerHit[] = Array.isArray(cf)
    ? cf
        .filter((m) => !mrNames.has(sameName(m.title)))
        .map((m) => ({ id: `cf:${m.modId}`, title: m.title, description: m.description, icon: m.icon, downloads: m.downloads, blocked: m.blocked, source: "cf" as const }))
    : [];
  const hits = interleave(mrHits, cfHits);
  const failed = [mr === "modrinthUnavailable" && all.mods.errors.modrinthUnavailable, cf === "curseforgeUnavailable" && all.mods.errors.curseforgeUnavailable].filter(
    (e): e is string => !!e,
  );
  const sourceHref = (o: string | null) => `/dashboard/servers/${server.id}/mods?${new URLSearchParams({ ...(query && { q: query }), ...(o && { off: o }) })}`;
  const modsPlan = planForRam(gameById("mods").ramGb);

  return (
    <div className="stack">
      <PanelTitle page="mods">{all.mods.title}</PanelTitle>
      <p className="muted">{format(cfOffered ? t.introBoth : t.intro, { version: mc ? `, Minecraft ${mc}` : "" })}</p>
      <SearchArea>
        {cfOffered && <SourceToggles off={off} href={sourceHref} label={all.mods.search} />}
        <SearchForm
          action={`/dashboard/servers/${server.id}/mods`}
          params={{ off: cfOffered ? (off ?? undefined) : undefined }}
          query={query}
          placeholder={all.mods.searchPlaceholder}
          label={all.mods.search}
          button={all.plugins.searchButton}
        />
        <SearchResults>
          <p className="muted small">{query ? format(all.plugins.results, { q: query }) : all.plugins.popular}</p>
          {failed.map((e) => (
            <p key={e} className="notice warn">
              {e}
            </p>
          ))}
          {(failed.length === 0 || hits.length > 0) && (
            <ModPicker
              id={server.id}
              hits={hits}
              needsPlan={!planAtLeast(server.plan, modsPlan)}
              planName={all.plans[modsPlan]}
              t={t}
              downloads={all.plugins.downloads}
              locale={locale}
            />
          )}
        </SearchResults>
      </SearchArea>
    </div>
  );
}
