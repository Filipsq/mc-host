import { Star } from "lucide-react";
import { format } from "@/i18n/messages";
import ReviewDrag from "@/components/ReviewDrag";
import type { HomeReviews } from "@/lib/reviews";

type Props = { items: HomeReviews["items"]; starsAria: string; replyFrom: string; label: string };

// The 1160px container fits at most five cards (including a partial one).
// Repeat just the leading edge, not the entire collection.
const OVERHANG = 5;

export default function ReviewMarquee({ items, starsAria, replyFrom, label }: Props) {
  if (!items.length) return null;
  const row = items.concat(Array.from({ length: OVERHANG }, (_, i) => items[i % items.length]));
  const cards = row.map((r, i) => {
    const copy = i >= items.length;
    return (
      <li key={`${r.id}-${copy ? "c" : ""}${i}`} className={`card review-card review-slide${copy ? " review-copy" : ""}`} aria-hidden={copy || undefined} inert={copy}>
        <span className="review-stars" aria-label={format(starsAria, { n: r.stars })}>
          {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={14} className={n <= r.stars ? "on" : undefined} aria-hidden />)}
        </span>
        <p className="review-text">{r.text}</p>
        {r.reply && (
          <div className="review-reply">
            <strong className="small">{replyFrom}</strong>
            <p>{r.reply}</p>
          </div>
        )}
        <p className="muted small">
          <strong>{r.name}</strong>
          {r.game && ` · ${r.game}`}
        </p>
      </li>
    );
  });
  return (
    <ReviewDrag label={label}>
      <ul className="review-track">
        {cards}
      </ul>
    </ReviewDrag>
  );
}
