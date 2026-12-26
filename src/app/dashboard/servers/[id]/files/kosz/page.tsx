import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { listTrash } from "@/lib/agent";
import { canChangeFiles } from "@/lib/files";
import { panelTitle } from "@/lib/panelTitle";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import PanelTitle from "../../PanelTitle";
import TrashList from "./TrashList";

export const generateMetadata = panelTitle((t) => t.files.trash.title);

/** What was deleted in Pliki lately, to put back with one click. */
export default async function TrashPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  const { id } = await params;
  const server = await getServerFor(id, session.user.id, "files");
  if (!server) notFound();
  const [all, { locale }, trash] = await Promise.all([
    getMessages(),
    getPreferences(),
    server.status === "AWAITING_PAYMENT" ? null : listTrash(server.id).catch(() => null),
  ]);
  const t = all.files;
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });
  const mb = new Intl.NumberFormat(locale, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 });
  return (
    <div className="stack">
      <Link className="back" href={`/dashboard/servers/${server.id}/files`}>← {t.title}</Link>
      <div className="stack-tight">
        <PanelTitle page="files">{t.trash.title}</PanelTitle>
        <p className="muted">{t.trash.intro}</p>
      </div>
      {!trash ? (
        <p className="notice warn">{t.unavailable}</p>
      ) : trash.entries.length === 0 ? (
        <p className="card muted">{t.trash.empty}</p>
      ) : (
        <TrashList
          id={server.id}
          canChange={canChangeFiles(server)}
          rows={trash.entries.map((e) => ({
            id: e.id,
            path: e.path,
            dir: e.type === "dir",
            note: [e.type === "file" && e.size >= 1024 ** 2 / 10 && mb.format(e.size / 1024 ** 2), format(t.trash.deleted, { date: dates.format(new Date(e.deleted)) })].filter(Boolean).join(" · "),
          }))}
          t={t}
        />
      )}
    </div>
  );
}
