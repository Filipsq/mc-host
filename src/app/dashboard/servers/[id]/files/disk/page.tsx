import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { File, FolderOpen } from "lucide-react";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { getServerFor } from "@/lib/access";
import { diskUsage, listWorlds } from "@/lib/agent";
import { getLiveDetailsOnce } from "@/lib/servers";
import { diskLimitMb, formatMb, hardDiskLimitMb } from "@/lib/disk";
import { activeLevel, canTrim } from "@/lib/worlds";
import { isMinecraft } from "@/lib/otherGames";
import { diskTip, type DiskTip } from "@/lib/diskTips";
import { panelTitle } from "@/lib/panelTitle";
import PanelTitle from "../../PanelTitle";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ path?: string }> };

// How safe deleting each kind is, which colours its hint.
const SAFETY: Record<DiskTip, "safe" | "careful" | "keep"> = {
  world: "careful",
  oldWorld: "careful",
  region: "careful",
  modBackups: "safe",
  logs: "safe",
  crashReports: "safe",
  mapRender: "careful",
  distantHorizons: "safe",
  archive: "safe",
  mods: "careful",
  plugins: "careful",
  serverFiles: "keep",
};

export const generateMetadata = panelTitle((t) => t.files.title);

/** "Co zajmuje miejsce": the biggest folders and files of one folder, with what the owner can do about them. */
export default async function DiskPage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const [{ id }, { path: rawPath = "" }] = await Promise.all([params, searchParams]);
  const server = await getServerFor(id, session.user.id, "files");
  if (!server) notFound();
  if (server.status === "AWAITING_PAYMENT") redirect(`/dashboard/servers/${id}/files`);
  const dir = rawPath.split("/").filter((p) => p && p !== "." && p !== "..").join("/");

  const minecraft = isMinecraft(server.edition);
  const [all, { locale }, { live, agent }, usage, worlds] = await Promise.all([
    getMessages(),
    getPreferences(),
    getLiveDetailsOnce(server.id, server.status),
    diskUsage(server.id, dir).catch(() => null),
    minecraft && server.edition !== "BEDROCK" ? listWorlds(server.id, server.edition).catch(() => null) : null,
  ]);
  const t = all.files.disk;
  const base = `/dashboard/servers/${server.id}`;
  const filesAt = (p: string) => `${base}/files${p ? `?path=${encodeURIComponent(p)}` : ""}`;
  const diskAt = (p: string) => `${base}/files/disk${p ? `?path=${encodeURIComponent(p)}` : ""}`;
  const size = (bytes: number) => formatMb(Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1024 / 1024)), locale);

  const worldNames = worlds?.worlds.map((w) => w.name) ?? [];
  const active = activeLevel(server);
  const rows = (usage?.entries ?? []).map((e) => ({ ...e, tip: diskTip(dir, e.name, e.type, worldNames, active) }));
  const tips = new Set(rows.map((r) => r.tip));
  const biggest = rows[0]?.size ?? 0;

  const limit = diskLimitMb(server);
  const used = agent?.diskMb;
  const crumbs = dir ? dir.split("/") : [];
  const trim = canTrim(server);

  return (
    <div className="wide-form stack">
      <header className="stack-tight">
        <p className="muted small">
          <Link href={filesAt(dir)}>{all.files.title}</Link>
        </p>
        <PanelTitle page="files">{t.title}</PanelTitle>
        <p className="muted">{t.intro}</p>
      </header>

      {used !== undefined && (
        <section className="card stack-tight">
          <span className="row">
            <strong>{format(t.usage, { used: formatMb(used, locale), limit: formatMb(limit, locale) })}</strong>
          </span>
          <span className={`meter ${used > limit ? "high" : used > limit * 0.8 ? "mid" : ""}`}>
            <span style={{ width: `${Math.min(100, Math.max(1, Math.round((used / limit) * 100)))}%` }} />
          </span>
          {live === "diskFull" ? (
            <p className="notice warn">{t.full}</p>
          ) : (
            used > limit && <p className="notice warn">{format(t.over, { hard: formatMb(hardDiskLimitMb(limit), locale) })}</p>
          )}
          <p className="muted small">{t.backupsNote}</p>
        </section>
      )}

      {!dir && (
        <section className="card stack-tight">
          <h3>{t.howTitle}</h3>
          <ol className="stack-tight">
            {trim && (
              <li>
                {t.steps.trim} <Link href={`${base}/worlds/trim`}>{t.trimLink}</Link>
              </li>
            )}
            {tips.has("modBackups") && <li>{t.steps.modBackups}</li>}
            {(tips.has("logs") || tips.has("crashReports")) && <li>{t.steps.logs}</li>}
            {tips.has("oldWorld") && (
              <li>
                {t.steps.worlds} <Link href={`${base}/worlds`}>{t.worldsLink}</Link>
              </li>
            )}
            <li>
              {t.steps.more}{" "}
              {server.plan !== "FREE" && (
                <>
                  <Link href={`${base}/addons`}>{t.addonsLink}</Link> ·{" "}
                </>
              )}
              <Link href={`${base}/upgrade`}>{t.upgradeLink}</Link>
            </li>
          </ol>
        </section>
      )}

      <nav className="crumbs" aria-label={all.files.top}>
        <Link href={diskAt("")}>{all.files.top}</Link>
        {crumbs.map((part, i) => (
          <span key={i}>
            {" / "}
            {i === crumbs.length - 1 ? <strong>{part}</strong> : <Link href={diskAt(crumbs.slice(0, i + 1).join("/"))}>{part}</Link>}
          </span>
        ))}
      </nav>

      {!usage ? (
        <p className="notice warn">{t.unavailable}</p>
      ) : rows.length === 0 ? (
        <p className="muted">{t.empty}</p>
      ) : (
        <section className="card stack">
          <ul className="disk-list">
            {rows.map((e) => {
              const p = dir ? `${dir}/${e.name}` : e.name;
              return (
                <li key={e.name} className="stack-tight">
                  <span className="row">
                    <span className="disk-name">
                      {e.type === "dir" ? (
                        <>
                          <FolderOpen size={16} aria-hidden className="file-icon dir" /> <Link href={diskAt(p)}>{e.name}</Link>
                        </>
                      ) : (
                        <>
                          <File size={16} aria-hidden className="file-icon" /> {e.name}
                        </>
                      )}
                    </span>
                    <strong className="small">{size(e.size)}</strong>
                  </span>
                  <span className="meter">
                    <span style={{ width: `${biggest ? Math.max(1, Math.round((e.size / biggest) * 100)) : 0}%` }} />
                  </span>
                  {e.tip && (
                    <span className={`disk-tip ${SAFETY[e.tip]} small`}>
                      <strong>{t[SAFETY[e.tip]]}:</strong> {t.tips[e.tip]}{" "}
                      {(e.tip === "world" || e.tip === "region") && trim && <Link href={`${base}/worlds/trim`}>{t.trimLink}</Link>}
                      {e.tip === "oldWorld" && <Link href={`${base}/worlds`}>{t.worldsLink}</Link>}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="row">
            <span className="muted small">
              {format(t.folderTotal, { size: size(usage.total) })}
              {usage.entries.length >= 30 && ` ${t.biggest}`}
            </span>
            <Link className="button secondary small" href={filesAt(dir)}>
              {t.open}
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}
