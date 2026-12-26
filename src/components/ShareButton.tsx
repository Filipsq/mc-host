"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";
import { copyText } from "@/lib/copyText";

/** Opens the phone's share menu with the text; on a computer (or where there's none) copies it. */
export default function ShareButton({ text, label, copied, className = "secondary small" }: { text: string; label: string; copied: string; className?: string }) {
  const [done, setDone] = useState(false);
  async function share() {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ text });
        return;
      } catch (err) {
        if ((err as Error).name === "AbortError") return; // closed without picking anyone
      }
    }
    if (!(await copyText(text))) return;
    setDone(true);
    setTimeout(() => setDone(false), 3000);
  }
  return (
    <button type="button" className={className} onClick={() => void share()}>
      {done ? <Check size={16} aria-hidden /> : <Share2 size={16} aria-hidden />} <span aria-live="polite">{done ? copied : label}</span>
    </button>
  );
}
