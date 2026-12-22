import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { addressLabel } from "@/lib/servers";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { formats } from "../format";

const SHOWN = 30;

type Props = { searchParams: Promise<{ q?: string }> };

/** The box above the tabs: customers and servers matching one text. A single match opens at once. */
export default async function AdminSearch({ searchParams }: Props) {
  await requireAdmin();
  const q = String((await searchParams).q ?? "").trim();
  if (!q) redirect("/admin");
  const [all, { locale }, users, servers] = await Promise.all([
    getMessages(),
    getPreferences(),
    db.user.findMany({
      where: { OR: [{ email: { contains: q, mode: "insensitive" } }, { chatName: { contains: q, mode: "insensitive" } }, { id: q }] },
      orderBy: { createdAt: "desc" },
      take: SHOWN,
      select: { id: true, email: true, createdAt: true, _count: { select: { servers: true } } },
    }),
    db.server.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { subdomain: { contains: q.toLowerCase().split(".")[0] } },
          { customDomain: { contains: q.toLowerCase() } },
          { owner: { email: { contains: q, mode: "insensitive" } } },
          { id: q },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: SHOWN,
      include: { owner: { select: { id: true, email: true } } },
    }),
  ]);
  if (users.length === 1 && servers.every((s) => s.ownerId === users[0].id)) redirect(`/admin/users/${users[0].id}`);
  if (users.length === 0 && servers.length === 1) redirect(`/admin/servers/${servers[0].id}`);

  const t = all.admin;
  const f = formats(locale);
  const more = <p className="muted small">{format(t.shown, { n: SHOWN })}</p>;
  return (
    <>
      <h2>{format(t.quickSearch.results, { q })}</h2>
      {users.length + servers.length === 0 && <p className="muted">{t.quickSearch.none}</p>}
      {users.length > 0 && (
        <section className="stack tight">
          <h3>{t.nav.users}</h3>
          <div className="table-scroll card flush">
            <table className="admin-table compact">
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <Link href={`/admin/users/${u.id}`}>{u.email}</Link>
                    </td>
                    <td className="muted">
                      {t.columns.servers}: {u._count.servers}
                    </td>
                    <td className="muted">
                      {t.columns.joined}: {f.date(u.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {users.length === SHOWN && more}
        </section>
      )}
      {servers.length > 0 && (
        <section className="stack tight">
          <h3>{t.nav.servers}</h3>
          <div className="table-scroll card flush">
            <table className="admin-table compact">
              <tbody>
                {servers.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/admin/servers/${s.id}`}>{s.name}</Link>
                    </td>
                    <td className="mono">{addressLabel(s)}</td>
                    <td>{all.plans[s.plan]}</td>
                    <td>
                      <Link href={`/admin/users/${s.owner.id}`}>{s.owner.email}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {servers.length === SHOWN && more}
        </section>
      )}
    </>
  );
}
