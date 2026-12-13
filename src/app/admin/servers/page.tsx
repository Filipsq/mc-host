import Link from "next/link";
import { Suspense } from "react";
import { Plan, Prisma, ServerStatus } from "@prisma/client";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { liveStates, machineStats } from "../data";
import { formats } from "../format";
import { LIVE_SORT_KEYS, PagedServerTable, SERVER_SORT_KEYS, sortServers, type ServerRow, type ServerSort, type ServerSortKey } from "../ServerTable";
import type { Messages } from "@/i18n/messages";
import type { Formats } from "../format";
import { nodes } from "@/lib/nodes";

const ALL = 5000;
// Fiq 2026-12-13: the list loaded slowly with every server on one page. 50 a page by default;
// sorting and search still cover every server because the server sorts before cutting the page.
const DEFAULT_PAGE = 50;

type Props = {
  searchParams: Promise<{
    q?: string;
    status?: string;
    plan?: string;
    node?: string;
    page?: string;
    limit?: string;
    sort?: string;
    dir?: string;
  }>;
};

export default async function AdminServers({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const [search, status, plan, nodeParam] = [params.q, params.status, params.plan, params.node].map((v) =>
    String(v ?? "").trim()
  );
  const page = Math.max(1, parseInt(params.page ?? "1", 10) || 1);
  const pageSize = params.limit === "all" ? ALL : Math.min(ALL, Math.max(DEFAULT_PAGE, parseInt(params.limit ?? "", 10) || DEFAULT_PAGE));
  const sort: ServerSort | null = (SERVER_SORT_KEYS as readonly string[]).includes(params.sort ?? "")
    ? { key: params.sort as ServerSortKey, dir: params.dir === "asc" ? "asc" : "desc" }
    : null;

  const allNodes = nodes();
  const where: Prisma.ServerWhereInput = {
    ...(Object.hasOwn(ServerStatus, status) && { status: status as ServerStatus }),
    ...(Object.hasOwn(Plan, plan) && { plan: plan as Plan }),
    ...(nodeParam && { node: nodeParam }),
    ...(search && {
      OR: [
        { name: { contains: search, mode: "insensitive" } },
        { subdomain: { contains: search.toLowerCase().split(".")[0] } },
        { owner: { email: { contains: search, mode: "insensitive" } } },
        { id: search },
        { node: { contains: search, mode: "insensitive" } },
      ],
    }),
  };

  // Every matching server comes from the database (quick); only the page's rows are drawn.
  // The machines' live answer is the slow part, so the table shows at once and fills it in when it comes.
  const [all, { locale }, rows] = await Promise.all([
    getMessages(),
    getPreferences(),
    db.server.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { owner: { select: { id: true, email: true } } },
    }),
  ]);

  const t = all.admin;
  const f = formats(locale);
  const totalCount = rows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const current = Math.min(page, totalPages);

  function link(p: number, s: ServerSort | null) {
    const qp = new URLSearchParams();
    if (search) qp.set("q", search);
    if (status) qp.set("status", status);
    if (plan) qp.set("plan", plan);
    if (nodeParam) qp.set("node", nodeParam);
    if (pageSize !== DEFAULT_PAGE) qp.set("limit", pageSize === ALL ? "all" : String(pageSize));
    if (s) {
      qp.set("sort", s.key);
      qp.set("dir", s.dir);
    }
    if (p > 1) qp.set("page", String(p));
    const qs = qp.toString();
    return `/admin/servers${qs ? `?${qs}` : ""}`;
  }
  const pageLink = (p: number) => link(p, sort);
  const sortHref = (s: ServerSort) => link(1, s);
  const table = { rows, all, f, sort, sortHref, page: current, pageSize };

  return (
    <>
      <form className="admin-filters" role="search">
        <input name="q" defaultValue={search} placeholder={t.searchServers} aria-label={t.search} />
        <select name="status" defaultValue={status} aria-label={t.status}>
          <option value="">
            {t.status}: {t.any}
          </option>
          {Object.values(ServerStatus).map((s) => (
            <option key={s} value={s}>
              {t.statuses[s]}
            </option>
          ))}
        </select>
        <select name="plan" defaultValue={plan} aria-label={t.plan}>
          <option value="">
            {t.plan}: {t.any}
          </option>
          {Object.values(Plan).map((p) => (
            <option key={p} value={p}>
              {all.plans[p]}
            </option>
          ))}
        </select>
        {allNodes.length > 1 && (
          <select name="node" defaultValue={nodeParam} aria-label={t.machine}>
            <option value="">
              {t.machine}: {t.any}
            </option>
            {allNodes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.id} {n.host && n.host !== "localhost" ? `(${n.host})` : ""}
              </option>
            ))}
          </select>
        )}
        {sort && <input type="hidden" name="sort" value={sort.key} />}
        {sort && <input type="hidden" name="dir" value={sort.dir} />}
        <select name="limit" defaultValue={pageSize === ALL ? "all" : String(pageSize)} aria-label="Limit">
          <option value="50">{format(t.perPage, { n: 50 })}</option>
          <option value="100">{format(t.perPage, { n: 100 })}</option>
          <option value="200">{format(t.perPage, { n: 200 })}</option>
          <option value="500">{format(t.perPage, { n: 500 })}</option>
          <option value="all">{t.perPageAll}</option>
        </select>
        <button type="submit" className="secondary">
          {t.filter}
        </button>
      </form>
      {/* Keyed by the address: clicking a header or another page shows the table at once instead of waiting for the machines. */}
      <Suspense
        key={pageLink(current)}
        fallback={
          sort && LIVE_SORT_KEYS.has(sort.key) ? (
            // Sorting by e.g. RAM needs every machine's answer before the first page is known.
            <p className="muted">{t.liveLoading}</p>
          ) : (
            <ServerPage {...table} live={null} />
          )
        }
      >
        <LiveServerPage {...table} />
      </Suspense>
      {totalPages > 1 && (
        <nav className="admin-pagination card flush" aria-label="Pagination">
          <span className="muted small">
            {format(t.pageInfo, { page: current, total: totalPages, count: totalCount })}
          </span>
          <div className="admin-pagination-buttons">
            {current > 1 ? (
              <Link href={pageLink(current - 1)} className="button secondary small">
                ← {t.pagePrev}
              </Link>
            ) : (
              <span className="button secondary small disabled" aria-disabled="true">
                ← {t.pagePrev}
              </span>
            )}
            <span className="small muted mono" style={{ margin: "0 6px" }}>
              {current} / {totalPages}
            </span>
            {current < totalPages ? (
              <Link href={pageLink(current + 1)} className="button secondary small">
                {t.pageNext} →
              </Link>
            ) : (
              <span className="button secondary small disabled" aria-disabled="true">
                {t.pageNext} →
              </span>
            )}
          </div>
        </nav>
      )}
      {totalPages <= 1 && totalCount > 0 && (
        <p className="muted small">{format(t.totalServersCount, { count: totalCount })}</p>
      )}
    </>
  );
}

type PageProps = {
  rows: ServerRow[];
  all: Messages;
  f: Formats;
  sort: ServerSort | null;
  sortHref: (s: ServerSort) => string;
  page: number;
  pageSize: number;
};

/** The page's rows, sorted across every matching server and then cut. */
function ServerPage({ rows, live, all, f, sort, sortHref, page, pageSize }: PageProps & { live: ReturnType<typeof liveStates> | null }) {
  const sorted = sortServers(rows, sort, { live, all, f });
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);
  return <PagedServerTable rows={pageRows} live={live} all={all} f={f} sort={sort} sortHref={sortHref} />;
}

/** The same page once the machines have answered (shared for 15 s between admin pages). */
async function LiveServerPage(props: PageProps) {
  const stats = await machineStats();
  return (
    <>
      {!stats && <p className="notice warn">{props.all.admin.agentDown}</p>}
      <ServerPage {...props} live={liveStates(props.rows, stats)} />
    </>
  );
}
