import { useRef, type PointerEvent, type MouseEvent } from "react";

/** Moved this far, a message answers when let go. */
const READY_PX = 52;
/** Past this it only stretches a little. */
const FREE_PX = 64;
/** A finger that moved less than this is still a tap or a hold. */
const SLOP_PX = 10;
const HOLD_MS = 450;
const BACK_MS = 220;

/**
 * Touch gestures on a list of messages, as in Messenger: pull one to the right
 * to answer it, hold it for its menu. Put the handlers on the list; its items
 * have `data-msg="<id>"` and get `data-swipe` ("move", "ready" or "back") and
 * the distance in `--swipe`, which the styles turn into movement. They also
 * need `touch-action: pan-y`, so the browser leaves sideways moves to this.
 * A mouse is left alone.
 */
export function useSwipeReply({ onReply, onHold }: { onReply?: (id: string) => void; onHold: (id: string) => void }) {
  const drag = useRef<{ el: HTMLElement; id: string; pointer: number; x: number; y: number; moving: boolean; ready: boolean; hold: ReturnType<typeof setTimeout> } | null>(null);
  const touched = useRef(false);
  const held = useRef(false);

  const finish = (answer: boolean) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    clearTimeout(d.hold);
    if (!d.moving) return;
    d.el.dataset.swipe = "back";
    d.el.style.setProperty("--swipe", "0px");
    setTimeout(() => {
      if (d.el.dataset.swipe !== "back") return; // pulled again already
      delete d.el.dataset.swipe;
      d.el.style.removeProperty("--swipe");
    }, BACK_MS);
    if (answer && d.ready) onReply?.(d.id);
  };

  return {
    onPointerDown(e: PointerEvent<HTMLElement>) {
      touched.current = e.pointerType !== "mouse";
      held.current = false;
      if (!touched.current) return;
      // A second finger: neither a pull nor a hold.
      if (!e.isPrimary) return finish(false);
      const target = e.target as Element;
      const el = target.closest<HTMLElement>("[data-msg]");
      // A sent console scrolls and is copied from by itself.
      if (!el || target.closest("pre")) return;
      const id = el.dataset.msg!;
      const hold = setTimeout(() => {
        if (drag.current?.el !== el || drag.current.moving) return;
        drag.current = null;
        if (target.closest("button, a")) return;
        navigator.vibrate?.(10);
        held.current = true;
        onHold(id);
      }, HOLD_MS);
      drag.current = { el, id, pointer: e.pointerId, x: e.clientX, y: e.clientY, moving: false, ready: false, hold };
    },
    onPointerMove(e: PointerEvent<HTMLElement>) {
      const d = drag.current;
      if (!d || e.pointerId !== d.pointer) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moving) {
        if (Math.hypot(dx, dy) < SLOP_PX) return;
        clearTimeout(d.hold);
        if (!onReply || dx < Math.abs(dy) * 1.2) {
          drag.current = null; // scrolling, or a pull the other way
          return;
        }
        d.moving = true;
        // From here on the list gets the moves, and letting go over a button doesn't press it.
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      const pulled = Math.max(0, dx - SLOP_PX);
      const ready = pulled >= READY_PX;
      if (ready && !d.ready) navigator.vibrate?.(10);
      d.ready = ready;
      d.el.dataset.swipe = ready ? "ready" : "move";
      d.el.style.setProperty("--swipe", `${pulled <= FREE_PX ? pulled : FREE_PX + (pulled - FREE_PX) * 0.15}px`);
    },
    onPointerUp(e: PointerEvent<HTMLElement>) {
      if (e.pointerId === drag.current?.pointer) finish(true);
    },
    onPointerCancel(e: PointerEvent<HTMLElement>) {
      if (e.pointerId === drag.current?.pointer) finish(false);
    },
    // Letting go after a hold presses nothing, whatever came under the finger meanwhile.
    onClickCapture(e: MouseEvent<HTMLElement>) {
      if (!held.current) return;
      held.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    // Holding a finger down would also open the browser's own menu (Android).
    onContextMenu(e: MouseEvent<HTMLElement>) {
      if (touched.current && !(e.target as Element).closest("a, pre")) e.preventDefault();
    },
  };
}
