"use client";

import { useEffect, useRef, type ReactNode } from "react";

const MS_PER_CARD = 12000;
const DRAG_START = 6;
const MAX_THROW = 3; // px/ms

// Autoplay, dragging, wheel and keyboard all move the same circular position.
// Measure from the first card to its duplicate, including the actual CSS gaps.
export function attachReviewLoop(box: HTMLElement) {
  const track = box.querySelector<HTMLElement>(".review-track");
  const first = track?.firstElementChild;
  const copy = track?.querySelector(".review-copy");
  if (!track || !first || !copy) return;

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const hover = matchMedia("(hover: hover)");
  let period = 0, stride = 0, position = 0, velocity = 0;
  let frame = 0, last = 0, visible = true;
  let pointer: number | null = null;
  let dragging = false, x = 0, time = 0;

  function move(delta: number) {
    if (!period) return;
    position = ((position + delta) % period + period) % period;
    track!.style.transform = "translateX(" + -position + "px)";
  }
  function measure() {
    const fraction = period ? position / period : 0;
    const start = first!.getBoundingClientRect().left;
    period = copy!.getBoundingClientRect().left - start;
    stride = first!.nextElementSibling!.getBoundingClientRect().left - start;
    position = fraction * period;
    move(0);
  }
  function auto() {
    return !reduced.matches && !(hover.matches && box.matches(":hover")) && !box.matches(":focus-visible");
  }
  function tick(now: number) {
    frame = 0;
    const dt = Math.min(50, Math.max(0, now - last));
    last = now;
    if (reduced.matches) velocity = 0;
    const play = auto();
    move(dt * (velocity + (play ? stride / MS_PER_CARD : 0)));
    velocity *= Math.exp(-dt / 325);
    if (Math.abs(velocity) < 0.005) velocity = 0;
    if (play || velocity) frame = requestAnimationFrame(tick);
  }
  function resume() {
    if (frame || !visible || pointer !== null) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    velocity = 0;
  }
  const abort = new AbortController();
  const signal = abort.signal;
  const resize = new ResizeObserver(measure);
  resize.observe(first);
  resize.observe(track);
  const viewport = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) resume();
    else stop();
  });
  viewport.observe(box);
  measure();
  resume();
  box.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0 || pointer !== null) return;
    box.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    x = e.clientX;
    time = e.timeStamp;
    stop();
  }, { signal });
  box.addEventListener("pointermove", e => {
    if (pointer !== e.pointerId) return;
    const dx = x - e.clientX;
    if (!dragging && Math.abs(dx) < DRAG_START) return;
    dragging = true;
    box.classList.add("dragging");
    move(dx);
    velocity = Math.max(-MAX_THROW, Math.min(MAX_THROW, dx / Math.max(1, e.timeStamp - time)));
    x = e.clientX;
    time = e.timeStamp;
  }, { signal });
  const end = (e: PointerEvent) => {
    if (pointer !== e.pointerId) return;
    if (e.type !== "pointerup" || e.timeStamp - time > 80) velocity = 0;
    pointer = null;
    dragging = false;
    box.classList.remove("dragging");
    resume();
  };
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    box.addEventListener(event, end, { signal });
  box.addEventListener("wheel", e => {
    if (e.ctrlKey || pointer !== null) return;
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (!dx || (!e.shiftKey && Math.abs(dx) < Math.abs(e.deltaY))) return;
    e.preventDefault();
    velocity = 0;
    move(dx * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? box.clientWidth : 1));
  }, { signal, passive: false });
  box.addEventListener("keydown", e => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    velocity = 0;
    move(e.key === "ArrowLeft" ? -stride : stride);
  }, { signal });
  box.addEventListener("pointerleave", resume, { signal });
  box.addEventListener("blur", resume, { signal });
  reduced.addEventListener("change", resume, { signal });
  hover.addEventListener("change", resume, { signal });

  return () => {
    stop();
    abort.abort();
    resize.disconnect();
    viewport.disconnect();
    box.classList.remove("dragging");
    track.style.transform = "";
  };
}

export default function ReviewDrag({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) return attachReviewLoop(ref.current);
  }, [children]);
  return <div ref={ref} className="review-marquee" role="region" aria-label={label} tabIndex={0}>{children}</div>;
}
