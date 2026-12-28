"use client";

import { useEffect, useRef, type ReactNode } from "react";

const DRAG_START = 6; // px before a press counts as a drag, so clicks stay clicks
const MAX_THROW = 3; // px per ms, so a hard flick passes a few cards and not the whole row
const GLIDE_TAU = 325; // ms, how slowly a thrown row loses its speed

/**
 * The frame around the sliding opinions: the row can be pulled left and right
 * with a finger or the mouse. Pulling moves the CSS animation's own clock, so the
 * loop has no ends, and after a throw the row glides back into its usual slide.
 * With animations turned off the frame is a plain scroller; there only the mouse
 * needs help, fingers already scroll it.
 */
export default function ReviewDrag({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = ref.current;
    const track = box?.firstElementChild as HTMLElement | null;
    if (!box || !track) return;
    let pointer: number | null = null;
    let dragging = false;
    let lastX = 0;
    let samples: { x: number; t: number }[] = [];
    let frame = 0;

    const slide = () => track.getAnimations()[0] as Animation | undefined;
    const duration = (a: Animation) => Number(a.effect?.getComputedTiming().duration) || 1;
    /** Width of one copy of the row with its gap: the distance of one loop. */
    const loop = () => (track.offsetWidth + (parseFloat(getComputedStyle(track).columnGap) || 0)) / 2;

    const moveBy = (dx: number) => {
      const a = slide();
      if (!a) {
        box.scrollLeft -= dx;
        return;
      }
      const total = duration(a);
      const time = Number(a.currentTime ?? 0) - (dx / loop()) * total;
      a.currentTime = ((time % total) + total) % total;
    };
    const hold = () => {
      cancelAnimationFrame(frame);
      track.style.animationPlayState = "paused";
    };
    const release = () => {
      track.style.animationPlayState = "";
      box.style.scrollSnapType = "";
    };
    /** Slows from the throw's speed (px/ms) to the row's own, or to a stop under a resting mouse. */
    const glide = (velocity: number) => {
      const a = slide();
      if (!a) return release();
      const own = -loop() / duration(a);
      let v = velocity;
      let last = performance.now();
      const step = (now: number) => {
        const dt = Math.min(Math.max(now - last, 0), 50);
        last = now;
        const target = matchMedia("(hover: hover)").matches && box.matches(":hover") ? 0 : own;
        v = target + (v - target) * Math.exp(-dt / GLIDE_TAU);
        moveBy(v * dt);
        if (Math.abs(v - target) < 0.005) release();
        else frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };

    const down = (e: PointerEvent) => {
      if (pointer !== null || !e.isPrimary || e.button !== 0) return;
      if (!slide() && e.pointerType !== "mouse") return;
      pointer = e.pointerId;
      dragging = false;
      lastX = e.clientX;
      samples = [{ x: e.clientX, t: e.timeStamp }];
      hold();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      if (e.buttons === 0) return end(e); // the button was let go where we couldn't see it
      if (!dragging) {
        if (Math.abs(e.clientX - lastX) < DRAG_START) return;
        dragging = true;
        lastX = e.clientX; // start from here, so the row doesn't jump
        box.classList.add("dragging");
        box.style.scrollSnapType = "none";
      }
      moveBy(e.clientX - lastX);
      lastX = e.clientX;
      samples.push({ x: e.clientX, t: e.timeStamp });
      while (e.timeStamp - samples[0].t > 200) samples.shift();
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = null;
      box.classList.remove("dragging");
      // Only the last moment counts: a finger that stopped before lifting doesn't throw.
      const newest = samples[samples.length - 1];
      const from = samples.find((s) => newest.t - s.t <= 100) ?? newest;
      const thrown = dragging && e.type === "pointerup" && e.timeStamp - newest.t < 100 && newest.t > from.t;
      const speed = thrown ? (newest.x - from.x) / (newest.t - from.t) : 0;
      glide(Math.max(-MAX_THROW, Math.min(MAX_THROW, speed)));
      dragging = false;
    };

    box.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      cancelAnimationFrame(frame);
      release();
      box.classList.remove("dragging");
      box.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);

  return <div ref={ref} className="review-marquee">{children}</div>;
}
