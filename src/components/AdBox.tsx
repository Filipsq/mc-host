"use client";

import { useEffect } from "react";
import { ADSENSE_CLIENT, ADSENSE_SLOT } from "@/lib/ads";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

// One AdSense unit for pages with real content, such as the guides. Google's rules:
// - never on pages without content or behind a login (the panel, log-in, forms);
// - the only label allowed is "Reklamy" / "Linki sponsorowane", no "support us" and no thank-yous.
// Takes no space and shows no label until Google fills it (globals.css .content-promo).
export default function AdBox() {
  useEffect(() => {
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // Blocked by an ad blocker or no ad to show: the box stays hidden.
    }
  }, []);

  if (!ADSENSE_SLOT) return null;
  return (
    <aside className="content-promo">
      <p className="muted small">Reklamy</p>
      <ins
        className="adsbygoogle"
        style={{ display: "block" }}
        data-ad-client={ADSENSE_CLIENT}
        data-ad-slot={ADSENSE_SLOT}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </aside>
  );
}
