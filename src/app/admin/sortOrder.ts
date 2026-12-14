/** What a cell sorts by: text, a number (dates as their time), or null for "nothing here", always last. */
export type SortValue = string | number | null;

export type SortDir = "asc" | "desc";

/** Orders two cell values like a clicked header does; empty cells go last either way. Pure, so the server can sort too. */
export function compareSortValues(x: SortValue, y: SortValue, dir: SortDir, collator: Intl.Collator) {
  if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
  const diff = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
  return dir === "asc" ? diff : -diff;
}

export const sortCollator = (locale: string) => new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
