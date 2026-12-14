"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { compareSortValues, sortCollator, type SortDir, type SortValue } from "./sortOrder";

export type { SortValue };

export type SortColumn = {
  label: string;
  /** Header shown only to screen readers (e.g. over a column of buttons). */
  labelHidden?: boolean;
  /** Unset means the column isn't sortable (e.g. buttons). */
  sortable?: boolean;
  /** Numbers and dates start biggest/newest first on the first click. */
  desc?: boolean;
};

export type SortRow = { key: string; cells: ReactNode[]; values: SortValue[] };

type Sort = { col: number; dir: SortDir };

/**
 * Sorting done by the server, for tables split into pages: the rows arrive already in order,
 * and each sortable header is a link that asks for the other order (null for a column that can't be sorted).
 */
export type ServerSort = { active: Sort | null; hrefs: (string | null)[] };

/**
 * An admin table whose headers sort it when clicked (again to flip the order).
 * Rows arrive already rendered from the server; until a header is clicked they keep the server's order.
 * The chosen order is remembered for the browser tab under `id`, so it survives filtering and reloads.
 */
export default function SortableTable({
  id,
  columns,
  rows,
  locale,
  server,
}: {
  id: string;
  columns: SortColumn[];
  rows: SortRow[];
  locale: string;
  server?: ServerSort;
}) {
  const [clientSort, setSort] = useState<Sort | null>(null);
  const sort = server ? server.active : clientSort;
  const storageKey = `admin-sort:${id}`;

  useEffect(() => {
    if (server) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as Sort | null;
      if (saved && columns[saved.col]?.sortable) setSort(saved);
    } catch {}
    // Only on first show; the columns don't change while the page is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const sorted = useMemo(() => {
    if (!sort || server) return rows;
    const collator = sortCollator(locale);
    return [...rows].sort((a, b) => compareSortValues(a.values[sort.col], b.values[sort.col], sort.dir, collator));
  }, [rows, sort, locale, server]);

  function choose(col: number) {
    const next: Sort =
      sort?.col === col ? { col, dir: sort.dir === "asc" ? "desc" : "asc" } : { col, dir: columns[col].desc ? "desc" : "asc" };
    setSort(next);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
  }

  return (
    <table className="admin-table">
      <thead>
        <tr>
          {columns.map((c, i) => {
            const active = sort?.col === i;
            return (
              <th
                key={i}
                aria-label={c.labelHidden ? c.label : undefined}
                aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
              >
                {server?.hrefs[i] ? (
                  <Link href={server.hrefs[i]} className={`th-sort${active ? " active" : ""}`} scroll={false}>
                    {c.label}
                    <span className="arrow" aria-hidden>
                      {active ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}
                    </span>
                  </Link>
                ) : c.sortable && !server ? (
                  <button type="button" className={`th-sort${active ? " active" : ""}`} onClick={() => choose(i)}>
                    {c.label}
                    <span className="arrow" aria-hidden>
                      {active ? (sort.dir === "asc" ? "▲" : "▼") : "↕"}
                    </span>
                  </button>
                ) : (
                  !c.labelHidden && c.label
                )}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => (
          <tr key={r.key}>{r.cells}</tr>
        ))}
      </tbody>
    </table>
  );
}
