import { NBT_FILE } from "@/lib/nbt";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { getLiveDetailsOnce } from "@/lib/servers";
import { getServerFor } from "@/lib/access";
import { diskLimitMb, formatMb } from "@/lib/disk";
import { format } from "@/i18n/messages";
import { listFiles, searchFiles, type FileEntry, type FileHit } from "@/lib/agent";
import { SearchArea, SearchForm, SearchResults } from "@/components/LiveSearch";
import { HardDrive, Trash2 } from "lucide-react";
import { canChangeFiles, EDIT_MAX_BYTES, type FileError } from "@/lib/files";
import { supportsPlugins } from "@/lib/plugins";
import PanelTitle from "../PanelTitle";
import FileBrowser, { type FileRow } from "./FileBrowser";
import { panelTitle } from "@/lib/panelTitle";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ path?: string; zip?: string; q?: string; show?: string }> };

export const generateMetadata = panelTitle((t) => t.files.title);

export default async function FilesPage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, { path = "", zip, q = "", show }] = await Promise.all([params, searchParams]);
  const server = await getServerFor(id, session.user.id, "files");
  if (!server) notFound();

  const [all, { locale }, { live, agent }] = await Promise.all([getMessages(), getPreferences(), getLiveDetailsOnce(server.id, server.status)]);
  const t = all.files;
  const zipError = zip && zip in t.errors ? (zip as FileError) : undefined;
  const query = q.trim().slice(0, 100);
  const created = server.status !== "AWAITING_PAYMENT";
  const [listing, found] = await Promise.all([
    created && !query ? listFiles(server.id, path).catch((err) => err as Error) : null,
    created && query ? searchFiles(server.id, query).catch((err) => err as Error) : null,
  ]);
  const dir = listing && !(listing instanceof Error) ? listing.path : "";
  const crumbs = dir && dir !== "." ? dir.split("/") : [];
  // Mod servers don't load plugins; say so where owners drop plugin jars.
  const modServer = server.edition === "JAVA" && !supportsPlugins(server);

  return (
    <div className="stack">
      <PanelTitle page="files">{t.title}</PanelTitle>
      {server.status === "AWAITING_PAYMENT" ? (
        <p className="notice">{t.notYet}</p>
      ) : query ? (
        <SearchArea>
          {!canChangeFiles(server) && <p className="notice warn">{t.readOnly}</p>}
          <SearchForm
            action={`/dashboard/servers/${server.id}/files`}
            params={{ path: path || undefined }}
            query={query}
            placeholder={t.searchPlaceholder}
            label={t.searchLabel}
            button={t.searchButton}
          />
          <SearchResults>
            <p>
              <Link href={`/dashboard/servers/${server.id}/files${path ? `?path=${encodeURIComponent(path)}` : ""}`}>{t.searchBack}</Link>
            </p>
            {!found || found instanceof Error ? (
              <p className="notice warn">{t.searchFailed}</p>
            ) : (
              <>
                {found.hits.length > 0 && <p className="muted small">{format(t.searchFound, { n: found.hits.length })}</p>}
                <FileBrowser
                  key={query}
                  id={server.id}
                  dir=""
                  query={query}
                  rows={hitRows(found.hits, locale)}
                  truncated={found.truncated}
                  canChange={canChangeFiles(server)}
                  zipError={zipError}
                  t={t}
                />
                {found.partial && <p className="muted small">{t.searchPartial}</p>}
              </>
            )}
          </SearchResults>
        </SearchArea>
      ) : !listing || listing instanceof Error ? (
        <>
          <p className="notice warn">{t.unavailable}</p>
          {path && <Link href={`/dashboard/servers/${server.id}/files`}>{t.top}</Link>}
        </>
      ) : (
        <>
          {!canChangeFiles(server) && <p className="notice warn">{t.readOnly}</p>}
          {(live === "online" || live === "starting") && dir === "." && <p className="notice">{t.runningWarn}</p>}
          {modServer && crumbs[0] === "plugins" && <p className="notice warn">{t.pluginsIgnored}</p>}
          {modServer && crumbs[0] === "mods" && <p className="notice">{t.modsOnly}</p>}
          {crumbs.join("/").toLowerCase() === "plugins/skript/scripts" && <p className="notice">{t.skriptHint}</p>}
          <SearchForm
            action={`/dashboard/servers/${server.id}/files`}
            params={{ path: dir === "." ? undefined : dir }}
            query=""
            placeholder={t.searchPlaceholder}
            label={t.searchLabel}
            button={t.searchButton}
          />
          <nav className="crumbs" aria-label={t.top}>
            <Link href={`/dashboard/servers/${server.id}/files`}>{t.top}</Link>
            {crumbs.map((part, i) => (
              <span key={i}>
                {" / "}
                {i === crumbs.length - 1 ? (
                  <strong>{part}</strong>
                ) : (
                  <Link href={`/dashboard/servers/${server.id}/files?path=${encodeURIComponent(crumbs.slice(0, i + 1).join("/"))}`}>
                    {part}
                  </Link>
                )}
              </span>
            ))}
          </nav>
          <p className="row wrap">
            <Link className="button secondary small" href={`/dashboard/servers/${server.id}/files/disk${dir === "." ? "" : `?path=${encodeURIComponent(dir)}`}`}>
              <HardDrive size={15} aria-hidden /> {dir === "." ? t.disk.button : t.disk.folderButton}
            </Link>
            <Link className="button secondary small" href={`/dashboard/servers/${server.id}/files/kosz`}>
              <Trash2 size={15} aria-hidden /> {t.trash.title}
            </Link>
          </p>
          <FileBrowser
            key={show}
            id={server.id}
            show={show}
            dir={dir === "." ? "" : dir}
            rows={fileRows(listing.entries, dir, locale)}
            truncated={listing.truncated}
            canChange={canChangeFiles(server)}
            zipError={zipError}
            t={t}
          />
          <p className="muted small">
            {t.restartNote} {server.edition === "JAVA" && dir === "." && t.settingsNote}
          </p>
          {agent?.diskMb !== undefined && (
            <p className="muted small">
              {format(t.usage, { used: formatMb(agent.diskMb, locale), limit: formatMb(diskLimitMb(server), locale) })}{" "}
              <Link href={`/dashboard/servers/${server.id}/files/disk`}>{t.disk.button}</Link>
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Search results as rows: each path is split into its folder and name. */
function hitRows(hits: FileHit[], locale: string): FileRow[] {
  return hits.flatMap((h) => {
    const cut = h.path.lastIndexOf("/");
    return fileRows([{ name: h.path.slice(cut + 1), type: h.type, size: h.size, modified: h.modified }], cut < 0 ? "." : h.path.slice(0, cut), locale);
  });
}

// Text files the editor opens; others can still be downloaded.
const TEXT = /\.(properties|ya?ml|json5?|txt|toml|cfg|conf|ini|log|md|sk|js|mcmeta|mcfunction|csv|xml|lang|sh|html?|css|secret)$/i;

function fileRows(entries: FileEntry[], dir: string, locale: string): FileRow[] {
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;
  const size = (n: number) => {
    const i = Math.min(units.length - 1, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024)));
    return new Intl.NumberFormat(locale, { style: "unit", unit: units[i], unitDisplay: "short", maximumFractionDigits: 1 }).format(n / 1024 ** i);
  };
  return entries.map((e) => ({
    name: e.name,
    path: dir === "." ? e.name : `${dir}/${e.name}`,
    dir: e.type === "dir",
    file: e.type === "file",
    size: e.type === "file" ? size(e.size) : "",
    modified: dates.format(new Date(e.modified)),
    editable: e.type === "file" && e.size <= EDIT_MAX_BYTES && (TEXT.test(e.name) || NBT_FILE.test(e.name)),
    zip: e.type === "file" && /\.zip$/i.test(e.name),
  }));
}
