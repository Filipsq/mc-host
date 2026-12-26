"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { LiveState } from "@/lib/servers";

const EVERY_MS = 10_000;

/**
 * Notices when the server's state changes without a click on this page: stopped
 * from another tab, by a friend, by a crash or by falling asleep. Asks only
 * while the page is on screen, and at once when it comes back.
 */
export default function LiveWatch({ id, live }: { id: string; live: LiveState }) {
  const router = useRouter();
  useEffect(() => {
    let stopped = false;
    let misses = 0;
    async function look() {
      if (document.hidden) return;
      const res = await fetch(`/api/servers/${id}/live`, { cache: "no-store" }).catch(() => null);
      const now = res?.ok ? ((await res.json().catch(() => null)) as { live: LiveState } | null)?.live : undefined;
      if (stopped || !now) return;
      if (now === live) misses = 0;
      // One missed answer from the machine happens; two in a row are worth showing.
      else if (now !== "unknown" || ++misses > 1) router.refresh();
    }
    const timer = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [id, live, router]);
  return null;
}
