import "./support/setup.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

delete process.env.BLACK_FRIDAY;
delete process.env.HALLOWEEN;
const { checkoutPromo, newYearOn, seasonalPromo, seasonalPromos } = await import("../src/lib/seasonal.ts");
const { salePrice } = await import("../src/lib/blackFriday.ts");

test("New Year starts on Dec 31 and includes Jan 2 in Warsaw, independently of server time zone", () => {
  for (const [timestamp, on] of [
    ["2026-12-30T22:59:59.999Z", false],
    ["2026-12-30T23:00:00Z", true],
    ["2027-01-02T22:59:59.999Z", true],
    ["2027-01-02T23:00:00Z", false],
  ]) {
    const date = new Date(timestamp);
    assert.equal(newYearOn(date), on);
    assert.equal(seasonalPromo(" NOWY ROK30 ", date)?.discount, on ? 30 : undefined);
  }
});

test("December 31 honours both rewards, preferring New Year if both were earned", () => {
  const eve = new Date("2026-12-31T22:59:59Z");
  assert.deepEqual(seasonalPromos(eve).map(p => p.code), ["nowyrok30", "gwiazdka10"]);
  assert.equal(seasonalPromo("gwiazdka10", eve).discount, 10);
  assert.equal(seasonalPromo("GWIAZDKA10", new Date("2026-12-31T23:00:00Z")), undefined);
  assert.equal(seasonalPromo("NOWYROK30GWIAZDKA10", eve), undefined);
  assert.equal(checkoutPromo("AWAITING_PAYMENT", "nowyrok30", eve).discount, 30);
  for (const status of ["ACTIVE", "SUSPENDED", "PROVISIONING", undefined]) {
    assert.equal(checkoutPromo(status, "nowyrok30", eve), undefined);
  }
});

test("checkout matches the plan picker, allows retries, excludes renewals and doesn't stack discounts", async (t) => {
  // Stop before any database write or contact with a payment provider.
  const stop = new Error("captured payment");
  let payment;
  globalThis.prisma = {
    user: { findUnique: async () => null, count: async () => 1 },
    payment: { create: async ({ data }) => { payment = data; throw stop; } },
  };
  t.after(() => { delete globalThis.prisma; });
  const { startCheckout, priceFor } = await import("../src/lib/billing.ts");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T10:00:00Z") });
  const order = {
    user: { id: "buyer", email: "local@example.test" },
    server: { id: "new", name: "Test", status: "AWAITING_PAYMENT" },
    plan: "STARTER", currency: "PLN", days: 30, method: "card", locale: "pl",
    promoCode: "NOWYROK30", startConsent: true, productName: "Starter",
  };
  async function check(overrides, amount, code) {
    await assert.rejects(startCheckout({ ...order, ...overrides }), err => err === stop);
    assert.equal(payment.amount, amount);
    assert.equal(payment.promoCode, code);
  }
  for (const currency of ["PLN", "EUR", "USD", "GBP"]) {
    for (const days of [7, 30, 60, 90]) {
      const expected = salePrice(priceFor("STARTER", days, currency), 30);
      await check({ currency, days }, Math.round(expected * 100), "nowyrok30");
    }
  }
  const full = Math.round(priceFor("STARTER", 30, "PLN") * 100);
  await check({ withAi: { amount: 15, days: 30 } }, Math.round(full * .7) + 1500, "nowyrok30");
  await check({ server: { ...order.server, status: "ACTIVE" } }, full, undefined);
  await check({ creatorId: "creator" }, Math.round(full * .9), undefined);
  await check({ days: 0, addonsOnly: { amount: 7, until: new Date() } }, 700, undefined);
  t.mock.timers.setTime(Date.parse("2027-01-02T23:00:00Z"));
  await check({}, full, undefined);
});
