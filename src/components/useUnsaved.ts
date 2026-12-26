"use client";

import { useCallback, useEffect, useRef } from "react";

// Asks before leaving; set while a page on screen has unsaved changes.
let guard: (() => boolean) | null = null;

/** Whether the page may be left now: asks when it has unsaved changes. For moves that aren't a link's click. */
export const mayLeave = () => guard?.() ?? true;

/**
 * While `dirty`, asks before the page is left with unsaved changes: by a link
 * in the panel, the Back button, a reload or closing the tab. Returns a
 * function that lets the page go without asking, for leaving on purpose.
 */
export function useUnsaved(dirty: boolean, text: string) {
  const leaving = useRef(false);

  useEffect(() => {
    if (!dirty) return;
    leaving.current = false;
    const ask = () => leaving.current || (leaving.current = window.confirm(text));
    guard = ask;

    const onUnload = (e: BeforeUnloadEvent) => {
      if (!leaving.current) e.preventDefault();
    };
    // Before the links' own handlers, which would already be on their way.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self") || !/^https?:$/.test(link.protocol)) return;
      if (link.origin === window.location.origin && link.pathname === window.location.pathname && link.search === window.location.search) return;
      if (ask()) return;
      e.preventDefault();
      e.stopPropagation();
    };
    // Back first lands on this extra entry for the same page, where it can still be asked about.
    let extra = true;
    window.history.pushState(null, "", window.location.href);
    const onPop = () => {
      if (!extra) return;
      extra = false;
      if (ask()) return window.history.back();
      extra = true;
      window.history.pushState(null, "", window.location.href);
    };

    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    return () => {
      guard = null;
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
      // Saved and still here: Back should leave with one press again.
      if (extra && !leaving.current) window.history.back();
    };
  }, [dirty, text]);

  return useCallback(() => {
    leaving.current = true;
  }, []);
}
