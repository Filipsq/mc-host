"use client";

import { useEffect, useReducer } from "react";

// Soon after the answer, and again in case the page was still taking it in.
const NUDGES_MS = [60, 300, 1000, 2500];

/**
 * Works around a React bug in Next 15: now and then the page gets a server
 * action's answer but never shows it, so a button stays "busy" until anything
 * else on the page changes. An empty change of this component's state after
 * each answer from the site is enough to wake it up.
 */
export default function ActionNudge() {
  const [, nudge] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!("PerformanceObserver" in window)) return;
    let timers: ReturnType<typeof setTimeout>[] = [];
    const observer = new PerformanceObserver((list) => {
      const answered = list
        .getEntries()
        .some((e) => (e as PerformanceResourceTiming).initiatorType === "fetch" && e.name.startsWith(window.location.origin) && !e.name.includes("/api/"));
      if (!answered) return;
      timers.forEach(clearTimeout);
      timers = NUDGES_MS.map((ms) => setTimeout(nudge, ms));
    });
    observer.observe({ type: "resource" });
    return () => {
      observer.disconnect();
      timers.forEach(clearTimeout);
    };
  }, []);
  return null;
}
