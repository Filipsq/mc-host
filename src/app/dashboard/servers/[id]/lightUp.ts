/**
 * Brings a field (its name="") or an element (its id) of a panel page to the
 * middle of the screen and lights it up, once the page at `target` is there:
 * it may still be on its way after the click that opens it.
 */
export function lightUp(target: string, { field, anchor }: { field?: string; anchor?: string }) {
  const until = Date.now() + 8000;
  const look = () => {
    const el = anchor ? document.getElementById(anchor) : field ? document.getElementsByName(field)[0] : null;
    const box = el && !anchor ? (el.closest("label:not([hidden]), fieldset") as HTMLElement | null) : el;
    if (box && window.location.pathname === target) {
      box.scrollIntoView({ behavior: "smooth", block: "center" });
      box.classList.remove("search-flash");
      void box.offsetWidth; // restart the glow when the same option is picked twice
      box.classList.add("search-flash");
      setTimeout(() => box.classList.remove("search-flash"), 2400);
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) el.focus({ preventScroll: true });
      return;
    }
    if (Date.now() < until) setTimeout(look, 120);
  };
  setTimeout(look, 60);
}
