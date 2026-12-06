import "server-only";
import type { User } from "@prisma/client";
import type { Locale } from "@/i18n/config";
import { db } from "./db";
import { stripe, stripeTestMode } from "./stripe";
import { cashbillEnabled, createCashbillPayment } from "./cashbill";
import { sendPush } from "./push";
import type { McoinPack } from "./mcoinPacks";

// Mcoins for the own mchosting.pl network (Filipsq/mc-server): a signed-in user
// picks a pack on /mcoiny and types a Minecraft nick, then pays like for a plan
// (cards through Stripe, BLIK and transfers through CashBill). The payment is a
// Payment with plan FREE and 0 days, tied to a McoinOrder. Once paid, the
// network's core plugin asks /api/mcoins/claim when that nick joins (or every
// minute for players online) and adds the mcoins to the player's account.
//
// deploy/.env: MCOIN_SERVER_KEY is the secret the network's core plugin sends
// (its config.yml, mcoins.key). Without it the shop is off.

/** Whether mcoins are sold: the network has a key to take them with. */
export function mcoinShopOn() {
  return (process.env.MCOIN_SERVER_KEY ?? "").length >= 16;
}

/** Makes an order waiting for payment and its payment page; returns the page URL. */
export async function startMcoinCheckout(opts: {
  user: Pick<User, "id" | "email">;
  pack: McoinPack;
  nick: string;
  locale: Locale;
  productName: string;
  method: "card" | "cashbill";
}) {
  const { user, pack, nick, locale } = opts;
  const currency = "PLN";
  const viaCashbill = opts.method !== "card" && cashbillEnabled(currency);
  if (!viaCashbill && stripeTestMode() && !(await db.user.count({ where: { id: user.id, admin: true } }))) {
    throw new Error("Stripe runs on test keys: only admins can pay");
  }
  const amount = pack.pln * 100;
  const payment = await db.payment.create({
    data: { userId: user.id, plan: "FREE", days: 0, amount, currency, startConsent: true, paysafecard: viaCashbill },
  });
  const order = await db.mcoinOrder.create({ data: { userId: user.id, nick, mcoins: pack.mcoins, paymentId: payment.id } });

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  const back = `${appUrl}/mcoiny?kupiono=${order.id}`;
  if (viaCashbill) {
    const cb = await createCashbillPayment(payment, { title: opts.productName, returnUrl: back, email: user.email });
    await db.payment.update({ where: { id: payment.id }, data: { cashbillId: cb.id } });
    return cb.url;
  }
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    ...(cashbillEnabled(currency) && { payment_method_types: ["card" as const] }),
    line_items: [
      {
        quantity: 1,
        price_data: { currency: "pln", unit_amount: amount, product_data: { name: opts.productName } },
      },
    ],
    customer_email: user.email,
    client_reference_id: payment.id,
    metadata: { paymentId: payment.id, mcoinOrderId: order.id },
    locale,
    success_url: back,
    cancel_url: `${appUrl}/mcoiny?anulowano=1`,
  });
  await db.payment.update({ where: { id: payment.id }, data: { stripeSessionId: session.id } });
  return session.url!;
}

/**
 * Part of applying a payment (fulfillPayment): when it bought mcoins, the order
 * becomes ready to take in game. Returns false when the payment isn't for
 * mcoins. Safe to call more than once.
 */
export async function fulfillMcoinPurchase(paymentId: string): Promise<boolean> {
  const order = await db.mcoinOrder.findUnique({ where: { paymentId } });
  if (!order) return false;
  const now = new Date();
  const claimed = await db.payment.updateMany({ where: { id: paymentId, status: "PENDING" }, data: { status: "PAID", paidAt: now } });
  if (claimed.count === 0) return true;
  await db.mcoinOrder.update({ where: { id: order.id }, data: { paidAt: now } });
  console.info("mcoins paid", order.id, order.nick, order.mcoins);
  await sendPush([order.userId], {
    title: `${order.mcoins} mcoin czeka na ${order.nick}`,
    body: "Wejdź na serwer, a mcoiny same dojdą na konto.",
    url: "/mcoiny",
  }).catch(() => {});
  return true;
}

/**
 * For the network: the paid mcoins waiting for these nicks, marked as taken.
 * Each order is given out once, even when two servers ask at the same moment.
 */
export async function claimMcoins(nicks: string[]) {
  const wanted = [...new Set(nicks.map((n) => n.toLowerCase()))].slice(0, 200);
  if (wanted.length === 0) return [];
  const waiting = await db.mcoinOrder.findMany({
    where: { paidAt: { not: null }, deliveredAt: null, nick: { in: wanted, mode: "insensitive" } },
    select: { id: true, nick: true, mcoins: true },
    orderBy: { paidAt: "asc" },
  });
  const now = new Date();
  const given: { id: string; nick: string; mcoins: number }[] = [];
  for (const order of waiting) {
    const taken = await db.mcoinOrder.updateMany({ where: { id: order.id, deliveredAt: null }, data: { deliveredAt: now } });
    if (taken.count === 1) given.push(order);
  }
  return given;
}
