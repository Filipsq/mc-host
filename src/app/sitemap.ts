import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site";
import { gamePages } from "@/lib/gamePages";
import { guides } from "@/lib/guides";
import { tools } from "@/lib/tools";

export const dynamic = "force-dynamic";

const PAGES = ["", "/poradniki", "/narzedzia", "/gry", "/faq", "/o-nas", "/signup", "/porownanie", "/prezent", "/aplikacja", "/kontakt", "/regulamin", "/polityka-prywatnosci"];

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    ...PAGES.map((path) => ({
      url: `${base}${path}`,
      changeFrequency: path === "" ? ("weekly" as const) : ("monthly" as const),
      priority: path === "" ? 1 : 0.5,
    })),
    ...guides().map((g) => ({
      url: `${base}/poradniki/${g.slug}`,
      lastModified: g.updated,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    ...tools().map((t) => ({
      url: `${base}/narzedzia/${t.slug}`,
      lastModified: t.updated,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    ...gamePages().map((g) => ({
      url: `${base}/gry/${g.slug}`,
      lastModified: g.updated,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
  ];
}
