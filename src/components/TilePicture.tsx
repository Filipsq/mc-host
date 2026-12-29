"use client";

import { useEffect, useRef, useState } from "react";

/** A gallery tile's big picture (over 100 KB each), loaded only as the tile comes near the screen. */
export default function TilePicture({ image, className }: { image?: string; className: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!el.current) return;
    const seen = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "300px" });
    seen.observe(el.current);
    return () => seen.disconnect();
  }, []);
  return <span ref={el} className={className} style={near && image ? { backgroundImage: `url("${image}")` } : undefined} />;
}
