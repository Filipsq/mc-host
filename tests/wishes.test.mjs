import "./support/setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

test("wishes respect consent, filters, input limits and campaign dates", async t => {
  const saved = [];
  globalThis.prisma = { newYearWish: { create: async ({ data }) => saved.push(data) } };
  t.after(() => { delete globalThis.prisma; });
  const { collectWish, wishFilters } = await import("../src/lib/wishes.ts");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T10:00:00Z") });
  const send = (...args) => collectWish(...args, "local");
  assert.equal(await send("  Zero lagów! ", "", false), "ok");
  assert.deepEqual(saved[0], { text: "Zero lagów!", nick: null, onStream: false });
  assert.equal(await send("Dużo graczy", "Lis_3", true), "ok");
  assert.equal(saved[1].onStream, true);
  assert.deepEqual(wishFilters.stream, { onStream: true, favorite: true });
  assert.ok(wishFilters.custom.text.notIn.includes(saved[0].text));
  assert.ok(wishFilters.preset.text.in.includes("Full servers!"));
  assert.ok(!wishFilters.custom.text.notIn.includes(saved[1].text));
  for (const args of [["   ", "", true], ["x".repeat(101), "", true], ["OK", "a@b", true], ["OK", "", "false"]]) {
    assert.equal(await send(...args), "invalid");
  }
  assert.equal(saved.length, 2);
  for (let i = 0; i < 3; i++) assert.equal(await send("GG", "", false), "ok");
  assert.equal(await send("GG", "", false), "limit");
  t.mock.timers.tick(60001);
  assert.equal(await send("GG", "", false), "ok");
  t.mock.timers.setTime(Date.parse("2027-01-02T23:00:00Z"));
  assert.equal(await send("GG", "", true), "closed");
  assert.equal(saved.length, 6);
});
