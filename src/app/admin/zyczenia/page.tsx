import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { wishFilters } from "@/lib/wishes";
import { getPreferences } from "@/i18n/server";
import WishBoard from "./WishBoard";
import "./wishes.css";

type Filter = keyof typeof wishFilters;
export default async function WishesPage({ searchParams }: { searchParams: Promise<{ filter?: string; page?: string }> }) {
  await requireAdmin();
  const { filter, page } = await searchParams;
  const mode = typeof filter === "string" && Object.hasOwn(wishFilters, filter) ? filter as Filter : "all";
  const where = wishFilters[mode];
  const size = mode === "stream" ? 1 : 30;
  const [{ locale }, total, count] = await Promise.all([
    getPreferences(), db.newYearWish.count(), db.newYearWish.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(count / size));
  const current = Math.min(pages, Math.max(1, Math.floor(Number(page)) || 1));
  const order = mode === "stream" ? "asc" : "desc";
  const rows = await db.newYearWish.findMany({
    where, orderBy: [{ createdAt: order }, { id: order }], take: size, skip: (current - 1) * size,
  });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" });
  return <WishBoard rows={rows.map(row => ({ ...row, createdAt: date.format(row.createdAt) }))}
    total={total} count={count} mode={mode} page={current} pages={pages} pl={locale === "pl"} />;
}
