import type { planById } from "@/lib/plans";

// Polish guide pages at /poradniki, written for people searching Google for
// "hosting Minecraft", "jak założyć serwer Minecraft" and similar. Plan sizes
// come from plans.ts, so the text stays right when a plan changes.
// In section bodies: [text](/path) is a link, a line starting with "- " is a list
// item, a line starting with "1. " is a numbered step and "![caption](/pomoc/x.png)"
// is a panel screenshot from public/pomoc (made by scripts/support-screenshots.mjs).

export type GuideSection = { heading: string; body: string[] };
// A short vertical video from our TikTok/YouTube, served from public/poradniki.
export type GuideVideo = { src: string; poster: string; name: string; seconds: number; uploaded: string };
export type GuideCategory = "start" | "konfiguracja" | "bezpieczenstwo" | "problemy" | "tryby";
export type Guide = {
  slug: string;
  category: GuideCategory;
  title: string; // <title> and the card on /poradniki
  h1: string;
  description: string; // meta description, ~150 characters
  updated: string; // YYYY-MM-DD
  intro: string;
  video?: GuideVideo;
  sections: GuideSection[];
  faq: { q: string; a: string }[];
};

type PlanSpec = ReturnType<typeof planById>;
export type GuidePlans = { free: PlanSpec; starter: PlanSpec; standard: PlanSpec; pro: PlanSpec; max: PlanSpec };
