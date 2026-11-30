import { SearchLink } from "./LiveSearch";

/** Where mods come from: Modrinth and CurseForge, searched together unless one is switched off. */
export type ModSource = "modrinth" | "cf";

const NAMES: Record<ModSource, string> = { modrinth: "Modrinth", cf: "CurseForge" };

/** The switched-off source from the link: ?off=modrinth|cf (an old ?src=cf means CurseForge only). */
export function offSource(off: string | undefined, src: string | undefined): ModSource | null {
  if (off === "modrinth" || off === "cf") return off;
  return src === "cf" ? "modrinth" : null;
}

/** A small tile in the site's colour, so a result says where it's from at a glance. */
export function SourceIcon({ source, size = 18 }: { source: ModSource; size?: number }) {
  return (
    <span className={`source-icon source-${source}`} style={{ width: size, height: size }} aria-hidden>
      {source === "modrinth" ? "M" : "CF"}
    </span>
  );
}

/** The site a result comes from, next to its download count. */
export function SourceTag({ source }: { source: ModSource }) {
  return (
    <span className="source-tag">
      <SourceIcon source={source} size={14} /> {NAMES[source]}
    </span>
  );
}

/**
 * Two buttons over the search, both on at first: a tap greys one out and the
 * search then looks only on the other. The last one on can't be switched off.
 */
export function SourceToggles({ off, href, label }: { off: ModSource | null; href: (off: ModSource | null) => string; label: string }) {
  return (
    <nav className="source-toggles" aria-label={label}>
      {(["modrinth", "cf"] as const).map((s) => {
        const on = off !== s;
        const only = on && off !== null;
        const target = on ? s : null; // on: switch it off; off: both on again
        return only ? (
          <span key={s} className="source-toggle on" aria-pressed="true" aria-disabled="true">
            <SourceIcon source={s} /> {NAMES[s]}
          </span>
        ) : (
          <SearchLink key={s} className={on ? "source-toggle on" : "source-toggle"} href={href(target)} aria-pressed={on}>
            <SourceIcon source={s} /> {NAMES[s]}
          </SearchLink>
        );
      })}
    </nav>
  );
}

/** Two result lists as one, taking turns, so neither site is pushed below the fold. */
export function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  return out;
}

/** A name to spot the same mod on both sites. */
export const sameName = (title: string) => title.toLowerCase().replace(/[^a-z0-9]/g, "");
