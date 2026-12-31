import "./support/setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
const { attachReviewLoop } = await import("../src/components/ReviewDrag.tsx");

test("home includes all published opinions and uses that same list for the average", async t => {
  const rows = Array.from({ length: 17 }, (_, i) => ({
    id: String(i), name: "Player", text: "OK", stars: i === 16 ? 1 : 5, game: null, reply: null,
  }));
  globalThis.prisma = { review: { findMany: async query => {
    assert.deepEqual(query.where, { shown: true });
    assert.equal(query.take, undefined);
    return rows;
  } } };
  t.after(() => { delete globalThis.prisma; });
  const { homeReviews } = await import("../src/lib/reviews.ts");
  const result = await homeReviews();
  assert.equal(result.count, 17);
  assert.equal(result.items.length, 17);
  assert.equal(result.average, 4.8);
});

test("drag and horizontal wheel wrap in both directions even with reduced motion", t => {
  const listeners = {};
  const frame = new Map();
  let stride = 294, resize;
  const node = i => ({ getBoundingClientRect: () => ({ left: i * stride }) });
  const track = {
    style: {}, firstElementChild: { ...node(0), nextElementSibling: node(1) },
    querySelector: () => node(17),
  };
  const box = {
    querySelector: () => track,
    addEventListener: (key, fn) => { listeners[key] = fn; },
    setPointerCapture() {}, classList: { add() {}, remove() {} },
  };
  class Observer { observe() {} disconnect() {} }
  Object.assign(globalThis, {
    matchMedia: () => ({ matches: true, addEventListener() {} }),
    requestAnimationFrame: fn => { frame.set(1, fn); return 1; },
    cancelAnimationFrame: id => frame.delete(id),
    IntersectionObserver: Observer,
    ResizeObserver: class extends Observer { constructor(fn) { super(); resize = fn; } },
  });
  t.after(() => {
    for (const key of ["matchMedia", "requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver", "ResizeObserver"])
      delete globalThis[key];
  });
  const destroy = attachReviewLoop(box);
  const position = () => -parseFloat(track.style.transform.slice(11)) || 0;
  const pointer = { pointerId: 7, isPrimary: true, button: 0, clientX: 0, timeStamp: 0 };
  listeners.pointerdown(pointer);
  listeners.pointermove({ ...pointer, clientX: 35 * stride, timeStamp: 50 });
  assert.equal(position(), 16 * stride);
  listeners.pointermove({ ...pointer, clientX: -52 * stride, timeStamp: 100 });
  assert.equal(position(), stride);
  listeners.pointerup({ ...pointer, timeStamp: 101 });
  frame.get(1)(performance.now() + 16);
  assert.equal(position(), stride);
  stride = 254;
  resize();
  assert.equal(position(), stride);
  const wheel = deltaX => listeners.wheel({ deltaX, deltaY: 0, preventDefault() {} });
  wheel(-2 * stride);
  assert.equal(position(), 16 * stride);
  wheel(18 * stride);
  assert.equal(position(), 0);
  listeners.wheel({ deltaX: 0, deltaY: 120, preventDefault: assert.fail });
  destroy();
});
