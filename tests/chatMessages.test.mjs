// The list of messages an open chat keeps (src/lib/chatMessages.ts).
import "./support/setup.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";

const { dropMessages, quoteText, updateMessages } = await import("../src/lib/chatMessages.ts");
const m = (n, more = {}) => ({ id: `m${n}`, at: `2026-12-30T12:00:0${n}.000Z`, ...more });
const ids = (list) => list.map((x) => x.id).join(" ");

test("a poll adds new messages by time and replaces changed ones", () => {
  const list = updateMessages([m(1), m(3)], [m(4), m(2), m(1, { reactions: "👍" })], 80);
  assert.equal(ids(list), "m1 m2 m3 m4");
  assert.equal(list[0].reactions, "👍");
});

test("one from before a full list stays out; a short list has room for it", () => {
  assert.equal(ids(updateMessages([m(2), m(3)], [m(1), m(4)], 2)), "m2 m3 m4");
  assert.equal(ids(updateMessages([m(2)], [m(1)], 2)), "m1 m2");
  assert.equal(ids(updateMessages([], [m(1)], 80)), "m1");
});

test("a deleted message goes, and with it what its answers quote", () => {
  const list = dropMessages([m(1), m(2, { reply: { id: "m1", text: "brzydkie" } }), m(3, { reply: { id: "m2", text: "ok" } })], new Set(["m1"]));
  assert.deepEqual(list.map((x) => x.reply), [{ id: "m1", text: "", gone: true }, { id: "m2", text: "ok" }]);
});

test("a quote is one line and not too long", () => {
  assert.equal(quoteText("raz\n\n  dwa"), "raz dwa");
  assert.equal([...quoteText("🔥".repeat(200))].length, 121);
});
