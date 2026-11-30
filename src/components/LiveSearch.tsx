"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";

/**
 * A search box, source buttons and category chips that only swap the results:
 * a plain GET form reloaded the whole browser page (menu and header flashed),
 * so these change the address in place and the server sends just the new page
 * content, while the old results stay greyed out until the new ones arrive.
 * Without JavaScript they are still a normal form and normal links.
 */
type Search = { pending: boolean; go: (href: string) => void };

const SearchContext = createContext<Search | null>(null);

function useGo(): Search {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = useCallback((href: string) => start(() => router.replace(href, { scroll: false })), [router]);
  return { pending, go };
}

function useSearch(): Search {
  const own = useGo();
  return useContext(SearchContext) ?? own;
}

/** Holds a search's controls and results, so the results know a new search is on its way. */
export function SearchArea({ children }: { children: ReactNode }) {
  const search = useGo();
  return <SearchContext value={search}>{children}</SearchContext>;
}

/** The results, greyed out while the next ones load. */
export function SearchResults({ children }: { children: ReactNode }) {
  const { pending } = useSearch();
  return (
    <div className={pending ? "stack search-results loading" : "stack search-results"} aria-busy={pending || undefined}>
      {children}
    </div>
  );
}

/** A link that changes the search (a source or a category) without reloading the page. */
export function SearchLink({ href, className, children, ...aria }: { href: string; className?: string; children: ReactNode; "aria-pressed"?: boolean; "aria-current"?: "true" }) {
  const { go } = useSearch();
  return (
    <a
      href={href}
      className={className}
      {...aria}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go(href);
      }}
    >
      {children}
    </a>
  );
}

const TYPING_PAUSE_MS = 450;

/** The search box: searches a moment after typing stops, or at once on Enter or the button. */
export function SearchForm({
  action,
  params = {},
  query,
  placeholder,
  label,
  button,
}: {
  action: string;
  /** Kept with every search, e.g. a switched-off source or a picked category. */
  params?: Record<string, string | undefined>;
  query: string;
  placeholder: string;
  label: string;
  button: string;
}) {
  const { pending, go } = useSearch();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [sent, setSent] = useState(query);
  const kept = Object.entries(params).filter((e): e is [string, string] => !!e[1]);

  // A chip or source link can clear the search; show that, but never under someone typing.
  useEffect(() => {
    setSent(query);
    if (input.current && document.activeElement !== input.current) input.current.value = query;
  }, [query]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const search = (value: string) => {
    clearTimeout(timer.current);
    const q = value.trim().slice(0, 100);
    if (q === sent) return;
    setSent(q);
    go(`${action}?${new URLSearchParams([...kept, ...(q ? [["q", q]] : [])])}`);
  };

  return (
    <form
      className="plugin-search"
      action={action}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        search(input.current?.value ?? "");
      }}
    >
      {kept.map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <input
        ref={input}
        name="q"
        type="search"
        defaultValue={query}
        placeholder={placeholder}
        aria-label={label}
        maxLength={100}
        onChange={(e) => {
          const value = e.currentTarget.value;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => search(value), TYPING_PAUSE_MS);
        }}
      />
      <button aria-busy={pending || undefined}>
        {pending ? <Loader2 size={16} className="spin" aria-hidden /> : <Search size={16} aria-hidden />} {button}
      </button>
    </form>
  );
}
