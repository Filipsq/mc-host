import Link from "next/link";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { TEST_PAYMENTS } from "@/lib/billing";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { formats } from "../format";
import SortableTable from "../SortableTable";
import { sortable, type ColumnDef } from "../sortable";
import { compareSortValues, sortCollator, type SortDir } from "../sortOrder";
import AdminPagination from "../AdminPagination";

// Fiq 2026-12-14: like the server list, 50 a page so it loads quickly. Sorting a column
// still sorts every user: the server sorts them all and then cuts the page.
const DEFAULT_PAGE = 50;
const ALL = 5000;
const SORT_KEYS = ["email", "joined", "language", "servers", "paid"] as const;
type SortKey = (typeof SORT_KEYS)[number];
type Sort = { key: SortKey; dir: SortDir };

type Props = { searchParams: Promise<{ q?: string; page?: string; limit?: string; sort?: string; dir?: string }> };

export default async function AdminUsers({ searchParams }: Props) {
  await requireAdmin();
  const params = await searchParams;
  const search = String(params.q ?? "").trim();
  const page = Math.max(1, parseInt(params.page ?? "1", 10) || 1);
  const pageSize = params.limit === "all" ? ALL : Math.min(ALL, Math.max(DEFAULT_PAGE, parseInt(params.limit ?? "", 10) || DEFAULT_PAGE));
  const sort: Sort | null = (SORT_KEYS as readonly string[]).includes(params.sort ?? "")
    ? { key: params.sort as SortKey, dir: params.dir === "asc" ? "asc" : "desc" }
    : null;

  const [all, { locale }, users] = await Promise.all([
    getMessages(),
    getPreferences(),
    db.user.findMany({
      where: search ? { email: { contains: search, mode: "insensitive" } } : {},
      orderBy: { createdAt: "desc" },
      take: ALL,
      select: {
        id: true,
        email: true,
        createdAt: true,
        locale: true,
        admin: true,
        deletedAt: true,
        _count: { select: { servers: true } },
        // Test payments took no money.
        payments: { where: { status: "PAID", OR: [{ stripeSessionId: null }, { NOT: TEST_PAYMENTS }] }, select: { amount: true, currency: true } },
      },
    }),
  ]);
  type User = (typeof users)[number];
  const t = all.admin;
  const f = formats(locale);

  const columns: (ColumnDef<User> & { key: SortKey })[] = [
    {
      key: "email",
      label: t.columns.email,
      value: (u) => u.email,
      cell: (u) => (
        <td>
          <Link href={`/admin/users/${u.id}`}>{u.email}</Link> {u.admin && <span className="chip">{t.adminChip}</span>}{" "}
          {u.deletedAt && <span className="chip">{all.accountDelete.deletedChip}</span>}
        </td>
      ),
    },
    { key: "joined", label: t.columns.joined, desc: true, value: (u) => u.createdAt, cell: (u) => <td className="nowrap">{f.date(u.createdAt)}</td> },
    { key: "language", label: t.columns.language, value: (u) => u.locale, cell: (u) => <td>{u.locale.toUpperCase()}</td> },
    { key: "servers", label: t.columns.servers, desc: true, value: (u) => u._count.servers, cell: (u) => <td>{u._count.servers}</td> },
    {
      // Mixed currencies can't be added up; zloty decides, the rest only breaks ties.
      key: "paid",
      label: t.columns.paid,
      desc: true,
      value: (u) => (u.payments.length ? u.payments.reduce((sum, p) => sum + (p.currency.toUpperCase() === "PLN" ? p.amount : 0), 0) : null),
      cell: (u) => <td className="nowrap">{f.totals(u.payments) || "–"}</td>,
    },
  ];

  let sorted = users;
  const sortCol = sort ? columns.findIndex((c) => c.key === sort.key) : -1;
  if (sort && sortCol >= 0) {
    const col = columns[sortCol];
    const collator = sortCollator(locale);
    const value = (u: User) => {
      const v = col.value!(u);
      return v instanceof Date ? v.getTime() : (v ?? null);
    };
    sorted = users
      .map((u) => ({ u, v: value(u) }))
      .sort((a, b) => compareSortValues(a.v, b.v, sort.dir, collator))
      .map((x) => x.u);
  }
  const totalCount = users.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const current = Math.min(page, totalPages);
  const shown = sorted.slice((current - 1) * pageSize, current * pageSize);

  function link(p: number, s: Sort | null) {
    const qp = new URLSearchParams();
    if (search) qp.set("q", search);
    if (pageSize !== DEFAULT_PAGE) qp.set("limit", pageSize === ALL ? "all" : String(pageSize));
    if (s) {
      qp.set("sort", s.key);
      qp.set("dir", s.dir);
    }
    if (p > 1) qp.set("page", String(p));
    const qs = qp.toString();
    return `/admin/users${qs ? `?${qs}` : ""}`;
  }
  const pageLink = (p: number) => link(p, sort);
  const hrefs = columns.map((c) =>
    link(1, { key: c.key, dir: sort?.key === c.key ? (sort.dir === "asc" ? "desc" : "asc") : c.desc ? "desc" : "asc" }),
  );

  return (
    <>
      <form className="admin-filters" role="search">
        <input name="q" defaultValue={search} placeholder={t.searchUsers} aria-label={t.search} />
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
          {t.search}
        </button>
      </form>
      {shown.length === 0 ? (
        <p className="muted">{t.noUsers}</p>
      ) : (
        <div className="table-scroll card flush">
          <SortableTable
            id="users"
            locale={locale}
            {...sortable(columns, shown, (u) => u.id)}
            server={{ active: sort && sortCol >= 0 ? { col: sortCol, dir: sort.dir } : null, hrefs }}
          />
        </div>
      )}
      {totalPages > 1 && (
        <AdminPagination
          page={current}
          totalPages={totalPages}
          info={format(t.pageInfoUsers, { page: current, total: totalPages, count: totalCount })}
          link={pageLink}
          t={t}
        />
      )}
      {totalPages <= 1 && totalCount > 0 && <p className="muted small">{format(t.totalUsersCount, { count: totalCount })}</p>}
      {totalCount >= ALL && <p className="muted small">{format(t.shown, { n: ALL })}</p>}
    </>
  );
}
