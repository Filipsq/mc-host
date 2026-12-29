import { cleanPromoFiles } from "@/lib/promoFiles";
import "server-only";
import { logServerEvent } from "./serverEvents";
import { catchUpChats } from "./supportBot";
import type { AiLevel, Payment, Plan, Prisma, Server, ServerStatus, User } from "@prisma/client";
import { db } from "./db";
import { stripe, stripeTestMode } from "./stripe";
import { cashbillEnabled, createCashbillPayment } from "./cashbill";
import * as agent from "./agent";
import { DELETE_UNDO_DAYS, agentSpec, applyToHost, beingMoved, changePort, destroyServer, getLiveState, moveIfFull, syncHostAliases, syncPeerRoutes } from "./servers";
import { creditStart } from "./creditStart";
import { planById } from "./plans";
import { nodeById, nodes } from "./nodes";
import { periodPrice, type PeriodDays } from "./periods";
import { canSellMemory, heldMemoryMb } from "./capacity";
import { diskLimitMb } from "./disk";
import { addonList, domainPaidFor, domainUntilAfter, hasMainAddress, hasOwnDomain, monthlyWithAddons, type AddonId } from "./addons";
import { assistantAfter } from "./assistant";
import { KEEP_DAYS, REMIND_BEFORE_DAYS, WARN_BEFORE_DELETE_DAYS, sendPlanMail, type ServerWithOwner } from "./planMail";
import { FREE_IDLE_DAYS, FREE_IDLE_FROM, WARN_BEFORE_IDLE_DELETE_DAYS, endOfPolishDay, idleDeletionDate, idleSince, logLineTime, newerVisit, summaryTimes } from "./idle";
import { monthOf, previousMonth } from "./monthSummary";
import { sendComebackReminders } from "./comeback";
import { keepHytaleAlive } from "./hytale";
import { notifyPriceChange, renewDueServers } from "./renewal";
import { REFERRAL_DAYS, claimReferral, sendReferralMail, type Inviter } from "./referrals";
import { countCreatorServer, sendCreatorRewardMail, withCreatorDiscount, type CreatorReward } from "./creator";
import { fulfillGiftPurchase } from "./gifts";
import { fulfillMcoinPurchase } from "./mcoins";
import { isHalloweenCode, withHalloweenDiscount } from "./halloween";
import { CHRISTMAS_CODE, CHRISTMAS_DISCOUNT, isChristmasCode } from "./christmas";
import { BLACK_FRIDAY_CODE, blackFridayOn, withBlackFridayDiscount } from "./blackFriday";
import { startOffers, startOfferEnds, withStartOfferDiscount } from "./startOffer";
import { RENEW_CODE_DISCOUNT, isRenewCodeFor, issueRenewCode, normalizeRenewCode, renewCodeDiscount } from "./renewCode";
import { checkMachines, tellLostPayment } from "./adminAlerts";
import { chipInMs, tellChipIn } from "./chipIn";
import { tellCrashes } from "./crashAlerts";
import { claimPayment } from "./claimPayment";
import { startQueued } from "./startQueue";
import { adminWorking } from "./adminWork";
import { runningJob } from "./serverJob";
import { xboxAllowed, xboxPaid, xboxUntilAfter } from "./xbox";
import { autoPaymentHelp } from "./paymentHelp";
import type { Currency, Locale } from "@/i18n/config";

// Paid plans are prepaid for 7 to 90 days (periods.ts) rather than auto-renewing
// subscriptions: BLIK and Przelewy24 can't charge automatically, and
// prepaid "extend your server" is what Polish players are used to.

const DAY = 24 * 60 * 60 * 1000;
// What the plan emails need to know about the server's owner.
const OWNER = { owner: { select: { email: true, locale: true } } } as const;
/** What `days` of the plan cost, with the add-ons (addons.ts). */
export function priceFor(plan: Plan, days: PeriodDays, currency: Currency, addons: readonly AddonId[] = []) {
  return periodPrice(monthlyWithAddons(plan, addons, currency), days);
}

/** Whether `code` is the server's renewal code and can still be used. */
async function renewCodeFits(serverId: string, code: string) {
  const s = await db.server.findUnique({ where: { id: serverId }, select: { renewCode: true, renewCodeUntil: true, renewCodeUsedAt: true } });
  return !!s && isRenewCodeFor(s, code);
}

/** The AI assistant in an order: days of a level with its budget for Claude, or only budget (a top-up: no days or level). */
export type AssistantOrder = { days: number; amount: number; level?: AiLevel; creditUsd: number };

/** Creates a pending payment and its payment page (CashBill, or Stripe Checkout outside PLN); returns the page URL. */
export async function startCheckout(opts: {
  user: Pick<User, "id" | "email">;
  server: Pick<Server, "id" | "name">;
  plan: Plan;
  days: PeriodDays | 0; // 0 for an upgrade
  currency: Currency;
  locale: Locale;
  productName: string;
  startConsent: boolean; // asked for the server to start before the withdrawal period ends
  autoRenew?: boolean; // save the card and renew automatically (renewal.ts); Stripe cards only, ignored where CashBill takes the payment
  method?: "card" | "cashbill"; // the pay button: "card" is Visa/Mastercard through Stripe, anything else BLIK/transfers through CashBill
  upgrade?: { from: Plan; amount: number; until: Date }; // the price difference for the time left until then (upgrade.ts); days is 0
  addons?: readonly AddonId[]; // every add-on the server has once paid (addons.ts)
  addonsOnly?: { amount: number; until: Date }; // add-ons bought for the time left until then (addonCost); days is 0
  xbox?: { days: number; amount: number }; // console joining for a free server (xbox.ts); days is 0 and nothing else changes
  domain?: { days: number; amount: number }; // an own domain for a free server (DOMAIN_DAYS in addons.ts); the same
  ai?: AssistantOrder; // the AI assistant for any server, or a top-up of its budget (assistant.ts); the same
  withAi?: AssistantOrder; // the AI assistant bought together with a new server's plan ("Utwórz z AI"); no code takes money off it
  creatorId?: string; // a creator code was entered (creator.ts): a new server's first payment costs less
  promoCode?: string; // seasonal code for a new server's first payment
  renewCode?: string; // the server's renewal code (renewCode.ts): a fifth off extending it, at most a month's worth
  adminTest?: boolean; // an admin's test server (Server.adminTest): bought for 0, applied at once, no Stripe
}) {
  const { user, server, plan, days, currency, locale, startConsent, upgrade, addonsOnly, xbox, domain, ai } = opts;
  const extra = xbox ?? domain ?? ai; // days of one feature, nothing else changes
  const addons = addonList(opts.addons);
  const adminTest = !!opts.adminTest;
  // Cards go through Stripe; BLIK and bank transfers in złoty through CashBill
  // (cashbill.ts), which Payment.paysafecard marks.
  const card = opts.method === "card";
  const paysafecard = !adminTest && !card && cashbillEnabled(currency);
  // An admin's test purchase saves no card, so it can't renew by itself.
  const autoRenew = !!opts.autoRenew && !upgrade && !addonsOnly && !extra && !paysafecard && !adminTest;
  // Test keys take no money, so only admins may check out with them (to try the site).
  if (!adminTest && !paysafecard && stripeTestMode() && !(await db.user.count({ where: { id: user.id, admin: true } }))) {
    throw new Error("Stripe runs on test keys: only admins can pay");
  }
  const oneOff = upgrade?.amount ?? addonsOnly?.amount ?? extra?.amount ?? 0;
  const full = Math.round((upgrade || addonsOnly || extra || !days ? oneOff : priceFor(plan, days, currency, addons)) * 100);
  const plain = !!days && !upgrade && !addonsOnly && !extra && !adminTest; // a plan bought or extended: codes and offers apply
  // The Black Friday sale (blackFriday.ts) beats every code and offer and isn't stacked with them;
  // a creator still gets the server counted.
  const sale = plain && blackFridayOn();
  const creatorId = plain ? opts.creatorId : undefined;
  const seasonal = plain && !sale && !creatorId ? opts.promoCode : undefined;
  const promoCode = seasonal && isChristmasCode(seasonal) ? CHRISTMAS_CODE
    : seasonal && isHalloweenCode(seasonal) ? seasonal : undefined;
  // Without a code, a first payment while the user's start offer runs (startOffer.ts) is cheaper too.
  const renewCode =
    plain && !sale && !creatorId && !promoCode && opts.renewCode && (await renewCodeFits(server.id, opts.renewCode)) ? normalizeRenewCode(opts.renewCode) : undefined;
  const startOffer = plain && !sale && !creatorId && !promoCode && !renewCode && (await startOfferEnds(user.id)) ? "start" : undefined;
  const amount = adminTest
    ? 0
    : sale
      ? withBlackFridayDiscount(full)
      : creatorId
      ? withCreatorDiscount(full)
      : promoCode
        ? (promoCode === CHRISTMAS_CODE ? Math.round(full * (100 - CHRISTMAS_DISCOUNT) / 100) : withHalloweenDiscount(full))
        : renewCode
          ? full - renewCodeDiscount(full, Math.round(priceFor(plan, 30, currency, addons) * 100))
          : startOffer
            ? withStartOfferDiscount(full)
            : full;
  // The assistant bought with the plan: added after every discount, which are for the plan only.
  const withAi = opts.withAi && days && !upgrade && !addonsOnly && !extra ? opts.withAi : undefined;
  const aiAmount = withAi && !adminTest ? Math.round(withAi.amount * 100) : 0;
  const payment = await db.payment.create({
    data: {
      userId: user.id,
      serverId: server.id,
      plan,
      days,
      amount: amount + aiAmount,
      currency,
      startConsent,
      autoRenew,
      upgradeFrom: upgrade?.from,
      addons,
      addonsOnly: !!addonsOnly,
      baseUntil: (upgrade ?? addonsOnly)?.until,
      xboxDays: xbox?.days ?? 0,
      domainDays: domain?.days ?? 0,
      aiDays: (ai ?? withAi)?.days ?? 0,
      aiLevel: (ai ?? withAi)?.level,
      aiCreditUsd: (ai ?? withAi)?.creditUsd ?? 0,
      creatorId,
      promoCode: sale ? BLACK_FRIDAY_CODE : (promoCode ?? renewCode ?? startOffer),
      paysafecard,
    },
  });

  const appUrl = process.env.APP_URL ?? "http://localhost:3000";
  // With the assistant, the buyer lands on its page (where it starts building a new server).
  const home = `${appUrl}/dashboard/servers/${server.id}`;
  const back = `${home}${ai || withAi ? "/asystent" : ""}`;
  if (adminTest) {
    // Marked like a Stripe test checkout, so it counts as a test payment (not revenue) and can be deleted in the admin panel.
    await db.payment.update({ where: { id: payment.id }, data: { stripeSessionId: `cs_test_admin_${payment.id}` } });
    await fulfillPayment(payment.id);
    return `${back}?payment=success`;
  }
  if (paysafecard) {
    const cb = await createCashbillPayment(payment, { title: opts.productName, returnUrl: `${back}?payment=success`, email: user.email });
    await db.payment.update({ where: { id: payment.id }, data: { cashbillId: cb.id } });
    return cb.url;
  }
  const session = await stripe().checkout.sessions.create({
    mode: "payment",
    // The card button takes cards only: BLIK and transfers cost much less at
    // CashBill. Without CashBill (other currencies, or PAYMENTS_PROVIDER=stripe)
    // the Stripe Dashboard decides the methods.
    ...(card && cashbillEnabled(currency) && { payment_method_types: ["card" as const] }),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: currency.toLowerCase(),
          unit_amount: payment.amount, // the saved order: the plan after any code, plus the assistant bought with it
          product_data: { name: opts.productName },
        },
      },
    ],
    // A card paid with is kept for automatic renewal; BLIK and Przelewy24 can't be charged again.
    ...(autoRenew
      ? { customer: await stripeCustomer(user), payment_method_options: { card: { setup_future_usage: "off_session" as const } } }
      : { customer_email: user.email }),
    client_reference_id: payment.id,
    metadata: { paymentId: payment.id, serverId: server.id },
    locale,
    success_url: `${back}?payment=success`,
    cancel_url: `${home}?payment=cancelled`,
  });

  await db.payment.update({ where: { id: payment.id }, data: { stripeSessionId: session.id } });
  return session.url!;
}

/** The user's Stripe customer, made the first time they save a card. */
export async function stripeCustomer(user: Pick<User, "id" | "email">) {
  const { stripeCustomerId } = await db.user.findUniqueOrThrow({ where: { id: user.id }, select: { stripeCustomerId: true } });
  if (stripeCustomerId) return stripeCustomerId;
  const customer = await stripe().customers.create({ email: user.email, metadata: { userId: user.id } });
  await db.user.update({ where: { id: user.id }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

/**
 * Applies a successful payment: extends or changes the server's plan, then
 * makes the game host match. Safe to call more than once for the same payment.
 */
export async function fulfillPayment(paymentId: string) {
  // A gift code bought for someone (gifts.ts): no server to change yet.
  if (await fulfillGiftPurchase(paymentId)) return;
  // Mcoins for the network (mcoins.ts): no server either.
  if (await fulfillMcoinPurchase(paymentId)) return;
  // A friend chipping in (chipIn.ts): more time on the plan the server has.
  if (await fulfillChipIn(paymentId)) return;
  // Console joining for a free server (xbox.ts): only its own days change.
  if (await fulfillXboxPayment(paymentId)) return;
  // An own domain for a free server: the same.
  if (await fulfillDomainPayment(paymentId)) return;
  // The AI assistant: its days and budget.
  // (Bought together with a plan, it's applied with the plan below.)
  if (await fulfillAssistantPayment(paymentId)) return;
  const now = new Date();
  let inviter: Inviter | null = null;
  let creator: CreatorReward | null = null;
  let addonsChanged = false;
  let lost = false;
  const server = await db.$transaction(async (tx) => {
    // Claim the payment first so a retried webhook can't apply it twice.
    if (!(await claimPayment(paymentId, now, tx))) return null;
    const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, include: { server: true } });
    const server = payment.server;
    lost = !server; // deleted before the payment went through
    if (!server) return null;

    // A friend's invite: the first long enough payment gets extra days, and so does whoever invited them.
    inviter = await claimReferral(tx, payment.userId, payment.days);
    // Bought with a creator code: counts for its owner once paid for long enough.
    creator = await countCreatorServer(tx, server, payment.days);
    const days = payment.days + (inviter ? REFERRAL_DAYS : 0) + (await claimApologyDays(tx, payment.userId));
    const paidUntil = upgradedUntil(server, payment, now) ?? new Date(creditStart(server, payment.plan, now).getTime() + days * DAY);
    const planChanged = server.plan !== payment.plan;
    // More backups are kept by the container, so it's rebuilt for them; disk and domain are sent below.
    const backupsChanged = server.addons.includes("backups") !== payment.addons.includes("backups");
    addonsChanged = addonList(server.addons).join() !== addonList(payment.addons).join();
    // The AI assistant bought with the plan ("Utwórz z AI").
    if (payment.aiDays > 0) await addAssistant(tx, server, payment, now);
    const needsHost = planChanged || backupsChanged || server.status === "AWAITING_PAYMENT" || server.status === "SUSPENDED";
    return tx.server.update({
      where: { id: server.id },
      data: {
        plan: payment.plan,
        addons: addonList(payment.addons),
        // Without the domain add-on any more, players use the mchosting.pl address again.
        // Days bought on the free plan still count after moving to a paid one.
        ...(!payment.addons.includes("domain") && !domainPaidFor(server, now) && !hasMainAddress(server) && { customDomain: null }),
        memoryMb: planById(payment.plan).ramGb * 1024,
        paidUntil,
        deletionWarnedAt: null,
        deleteAt: null, // paid for after deleting it: they want it back
        // Paid with its renewal code: used up.
        ...(payment.promoCode && payment.promoCode === server.renewCode && { renewCodeUsedAt: now }),
        ...(needsHost && { status: "PROVISIONING" }),
      },
      include: OWNER,
    });
  });
  if (lost) await tellLostPayment(paymentId);
  if (!server) return;

  // The card paid with, kept for automatic renewal if the buyer asked for it.
  const saved = await saveRenewalCard(paymentId);
  // Before provisioning, which may wait for an image download.
  await sendPlanMail("paid", saved ?? server);
  if (inviter) await sendReferralMail(inviter);
  if (creator) await sendCreatorRewardMail(creator);
  if (addonsChanged) {
    await syncDiskLimits().catch((err) => console.error("disk limits not sent", err));
    await syncHostAliases().catch((err) => console.error("host aliases not sent", err));
  }
  // Renewed without console joining: the broadcaster goes, with its sign-in.
  if (server.xbox && !xboxAllowed(server)) {
    await db.server.update({ where: { id: server.id }, data: { xbox: false } });
    await agent.disableXbox(server.id).catch((err) => console.error("xbox not stopped", server.id, err));
  }
  if (server.status === "PROVISIONING") await provision(server);
}

/** Money chipped in for a paid server: its worth in time on the plan it has now. Safe to call more than once. */
async function fulfillChipIn(paymentId: string): Promise<boolean> {
  const chipIn = await db.chipIn.findUnique({ where: { paymentId } });
  // Without its row (the server was deleted and took it along) the payment is told to the admins as lost, like any other.
  if (!chipIn) return false;
  const now = new Date();
  const server = await db.$transaction(async (tx) => {
    if (!(await claimPayment(paymentId, now, tx))) return null;
    // Two friends may pay at the same moment: each adds to what the other left.
    await tx.$queryRaw`SELECT "id" FROM "Server" WHERE "id" = ${chipIn.serverId} FOR UPDATE`;
    const s = await tx.server.findUniqueOrThrow({ where: { id: chipIn.serverId } });
    await tx.chipIn.update({ where: { id: chipIn.id }, data: { paidAt: now } });
    // Counted on the plan it has at this moment, so money sent before an upgrade doesn't buy the bigger plan at the old price.
    const from = s.paidUntil && s.paidUntil > now ? s.paidUntil : now;
    return tx.server.update({
      where: { id: s.id },
      data: {
        paidUntil: new Date(from.getTime() + chipInMs(s, chipIn.amount)),
        deletionWarnedAt: null,
        ...(s.status === "SUSPENDED" && { status: "PROVISIONING" as const }),
      },
      include: OWNER,
    });
  });
  if (!server) return true;
  await tellChipIn(chipIn, server);
  if (server.status === "PROVISIONING") await provision(server);
  return true;
}

/**
 * A payment for a free server's console joining: adds its days, turns the
 * feature on and starts the broadcaster. Safe to call more than once.
 */
async function fulfillXboxPayment(paymentId: string): Promise<boolean> {
  const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { xboxDays: true, serverId: true } });
  if (payment.xboxDays <= 0) return false;
  const now = new Date();
  if (!(await claimPayment(paymentId, now))) return true;
  const server = payment.serverId ? await db.server.findUnique({ where: { id: payment.serverId } }) : null;
  if (!server) {
    await tellLostPayment(paymentId); // deleted before the payment went through
    return true;
  }
  const updated = await db.server.update({
    where: { id: server.id },
    data: { xbox: true, xboxUntil: xboxUntilAfter(server, payment.xboxDays, now) },
  });
  console.info("xbox paid", server.id, payment.xboxDays, "days, until", updated.xboxUntil?.toISOString());
  // Not made on its machine yet (never started): it starts with the server.
  await agent.enableXbox(server.id).catch((err) => {
    if (!(err instanceof agent.AgentError && err.status === 404)) console.error("xbox not started after payment", server.id, err);
  });
  return true;
}

/**
 * A payment for a free server's own domain: adds its days. The owner then sets
 * the domain on the Dodatki page, as on a paid plan. Safe to call more than once.
 */
async function fulfillDomainPayment(paymentId: string): Promise<boolean> {
  const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { domainDays: true, serverId: true } });
  if (payment.domainDays <= 0) return false;
  const now = new Date();
  if (!(await claimPayment(paymentId, now))) return true;
  const server = payment.serverId ? await db.server.findUnique({ where: { id: payment.serverId } }) : null;
  if (!server) {
    await tellLostPayment(paymentId); // deleted before the payment went through
    return true;
  }
  const updated = await db.server.update({ where: { id: server.id }, data: { domainUntil: domainUntilAfter(server, payment.domainDays, now) } });
  console.info("own domain paid", server.id, payment.domainDays, "days, until", updated.domainUntil?.toISOString());
  // A domain already set (bought more days in time) keeps working.
  if (updated.customDomain) await syncHostAliases().catch((err) => console.error("host aliases not sent", err));
  return true;
}

/** Adds what a payment bought of the AI assistant to its server: days, level and budget. */
async function addAssistant(tx: Prisma.TransactionClient, server: Server, payment: Pick<Payment, "aiDays" | "aiLevel" | "aiCreditUsd">, now: Date) {
  const { add, data } = assistantAfter(server, payment, now);
  // Added, not set: the assistant may be spending from it right now.
  const { aiCreditUsd } = await tx.server.update({ where: { id: server.id }, data: { ...data, aiCreditUsd: { increment: add } } });
  return tx.server.update({ where: { id: server.id }, data: { aiCreditFull: aiCreditUsd } });
}

/**
 * A payment for the AI assistant: its days, level and budget for Claude, or
 * only budget (a top-up). Safe to call more than once.
 */
async function fulfillAssistantPayment(paymentId: string): Promise<boolean> {
  const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { aiDays: true, aiLevel: true, aiCreditUsd: true, days: true, serverId: true } });
  if ((payment.aiDays <= 0 && payment.aiCreditUsd <= 0) || payment.days > 0) return false;
  const now = new Date();
  // Together, so a failure halfway leaves the payment to be applied on the next try.
  let lost = false;
  const updated = await db.$transaction(async (tx) => {
    if (!(await claimPayment(paymentId, now, tx))) return null;
    const server = payment.serverId ? await tx.server.findUnique({ where: { id: payment.serverId } }) : null;
    lost = !server; // deleted before the payment went through
    return server && addAssistant(tx, server, payment, now);
  });
  if (lost) await tellLostPayment(paymentId);
  if (!updated) return true;
  console.info("assistant paid", updated.id, updated.aiLevel, payment.aiDays, "days, until", updated.aiUntil?.toISOString(), "budget", updated.aiCreditUsd.toFixed(3));
  return true;
}

/**
 * Servers whose bought days of an own domain ran out, without the add-on on a
 * paid plan: the domain is forgotten and players use the mchosting.pl address again.
 */
async function stopExpiredDomains(now: Date) {
  const over = await db.server.findMany({ where: { customDomain: { not: null }, domainUntil: { lt: now } } });
  let stopped = 0;
  for (const s of over) {
    if (hasOwnDomain(s, now) || hasMainAddress(s)) continue; // the add-on on a paid plan, or our own domain
    const { count } = await db.server.updateMany({ where: { id: s.id, domainUntil: { lt: now } }, data: { customDomain: null } });
    if (count === 0) continue;
    console.info("own domain ran out", s.id, s.customDomain, "paid until", s.domainUntil?.toISOString());
    stopped++;
  }
  if (stopped > 0) await syncHostAliases();
  return stopped;
}

/**
 * Servers whose bought console joining has run out: it's turned off and the
 * broadcaster, with its sign-in, is removed, unless a paid plan has the add-on.
 */
async function stopExpiredXbox(now: Date) {
  const over = await db.server.findMany({ where: { xbox: true, xboxUntil: { lt: now } }, include: OWNER });
  let stopped = 0;
  for (const s of over) {
    if (xboxPaid(s, now)) continue;
    const { count } = await db.server.updateMany({ where: { id: s.id, xbox: true, xboxUntil: { lt: now } }, data: { xbox: false } });
    if (count === 0) continue;
    await agent.disableXbox(s.id).catch((err) => console.error("xbox not stopped", s.id, err));
    console.info("xbox ran out", s.id, "paid until", s.xboxUntil?.toISOString());
    stopped++;
  }
  return stopped;
}

/**
 * A free server's reward for watched ads ran out (adReward.ts): it is rebuilt without the
 * extra slots and RAM. One that is running keeps them until a later run finds it stopped or asleep,
 * so nobody playing is thrown out.
 */
async function endAdBoosts(now: Date) {
  const over = await db.server.findMany({ where: { adBoost: { gt: 0 }, adBoostUntil: { lt: now } } });
  let ended = 0;
  for (const s of over) {
    const live = await getLiveState(s).catch(() => "unknown" as const);
    if (live === "online" || live === "starting" || live === "restarting" || live === "unknown") continue;
    const { count } = await db.server.updateMany({ where: { id: s.id, adBoost: { gt: 0 }, adBoostUntil: { lt: now } }, data: { adBoost: 0 } });
    if (count === 0) continue;
    await applyToHost({ ...s, adBoost: 0 }).catch((err) => console.error("ad reward not taken off", s.id, err));
    ended++;
  }
  return ended;
}

/** Tells the machines every server's disk limit (also servers made before there were limits, and after an agent lost its state). */
export async function syncDiskLimits() {
  const onAgent = await db.server.findMany({
    where: { status: { not: "AWAITING_PAYMENT" } },
    select: { id: true, plan: true, addons: true },
  });
  await agent.setDiskLimits(Object.fromEntries(onAgent.map((s) => [s.id, diskLimitMb(s)])));
}

/**
 * Where an upgrade leaves the paid period: where it was, since only the
 * difference was paid. If the period changed since the checkout began (it was
 * extended, ran out, or the plan changed), that difference was counted for other
 * days: the time left and what was paid become days of the new plan instead, by
 * price, add-ons included. Otherwise a checkout opened a day before the end and
 * paid after extending would give months of the bigger plan for a few grosze.
 */
function upgradedUntil(server: Server, payment: Payment, now: Date): Date | null {
  if (!payment.upgradeFrom && !payment.addonsOnly) return null;
  const from = payment.upgradeFrom ?? payment.plan;
  const left = server.paidUntil && server.plan !== "FREE" ? Math.max(0, server.paidUntil.getTime() - now.getTime()) : 0;
  if (left > 0 && server.plan === from && payment.baseUntil?.getTime() === server.paidUntil!.getTime()) return server.paidUntil;
  const currency = payment.currency as Currency;
  const monthly = monthlyWithAddons(payment.plan, addonList(payment.addons), currency);
  const kept = (left * monthlyWithAddons(server.plan, addonList(server.addons), currency)) / monthly;
  return new Date(now.getTime() + kept + (payment.amount / 100 / (monthly / 30)) * DAY);
}

/**
 * After a Checkout payment where the buyer asked for automatic renewal: keeps
 * the card it was paid with on the server. Paid with BLIK or Przelewy24, there
 * is nothing to keep. Returns the server when it changed; never throws.
 */
async function saveRenewalCard(paymentId: string) {
  try {
    const payment = await db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (!payment.autoRenew || !payment.serverId || !payment.stripeSessionId) return null;
    const session = await stripe().checkout.sessions.retrieve(payment.stripeSessionId, { expand: ["payment_intent.payment_method"] });
    const intent = session.payment_intent;
    const method = intent && typeof intent !== "string" ? intent.payment_method : null;
    if (!method || typeof method === "string" || method.type !== "card" || !method.card) return null;
    const brand = method.card.brand.charAt(0).toUpperCase() + method.card.brand.slice(1);
    return await db.server.update({
      where: { id: payment.serverId },
      data: {
        autoRenew: true,
        renewDays: payment.days,
        renewCurrency: payment.currency,
        renewCard: method.id,
        renewCardLabel: `${brand} •••• ${method.card.last4}`,
      },
      include: OWNER,
    });
  } catch (err) {
    console.error("saving the renewal card failed", paymentId, err);
    return null;
  }
}

/** Days the payer gets on top to make up for a payment of theirs that didn't go through (testPayments.ts), once. */
async function claimApologyDays(tx: Prisma.TransactionClient, userId: string) {
  const { apologyDays } = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { apologyDays: true } });
  if (apologyDays <= 0) return 0;
  const { count } = await tx.user.updateMany({ where: { id: userId, apologyDays }, data: { apologyDays: 0 } });
  return count ? apologyDays : 0;
}

export type GiftResult = { error?: "free" | "soldOut" | "failed"; server?: Server };

/**
 * Extends the paid period by `days` without a payment, starting the server if
 * it's suspended or unpaid: an admin's gift (e.g. to make up for downtime) or
 * days its owner got for inviting a friend.
 */
export async function giftDays(serverId: string, days: number, why = "admin gift"): Promise<GiftResult> {
  const now = new Date();
  const s = await db.server.findUnique({ where: { id: serverId } });
  if (!s) return {};
  if (s.plan === "FREE") return { error: "free" };
  const needsHost = s.status === "AWAITING_PAYMENT" || s.status === "SUSPENDED";
  if (needsHost && !(await canSellMemory(s.memoryMb, s.memoryMb))) return { error: "soldOut" };
  const from = s.paidUntil && s.paidUntil > now ? s.paidUntil : now;
  const server = await db.server.update({
    where: { id: s.id },
    data: {
      paidUntil: new Date(from.getTime() + days * DAY),
      deletionWarnedAt: null,
      ...(needsHost && { status: "PROVISIONING" }),
    },
  });
  console.info(why, server.id, days, "days, paid until", server.paidUntil?.toISOString());
  await logServerEvent(server, "giftDays", `+${days} dni (${why}), do ${server.paidUntil?.toISOString().slice(0, 10)}`);
  if (server.status === "PROVISIONING" && !(await provision(server))) return { error: "failed", server };
  return { server };
}

export type AdminPlanResult = { error?: "noDays" | "soldOut" | "failed"; server?: Server };

/**
 * An admin switches any server, a free one too, to a paid plan for free (Fiq asked
 * 2026-11-26): the same world, the plan's RAM and disk, and `days` more of it. Like a
 * payment for that plan, days left of another paid plan become days of the new one by
 * price. A free server becomes a normal paid one: always on, never deleted for being
 * idle; when the days run out it is suspended like any other. Automatic card renewal is
 * turned off on a plan change, so the customer is never charged for a plan they didn't pick.
 */
export async function adminChangePlan(serverId: string, plan: Exclude<Plan, "FREE">, days: number): Promise<AdminPlanResult> {
  const now = new Date();
  const s = await db.server.findUnique({ where: { id: serverId } });
  if (!s) return {};
  const start = creditStart(s, plan, now);
  if (days <= 0 && start <= now) return { error: "noDays" };
  const planChanged = s.plan !== plan;
  const needsHost = planChanged || s.status === "AWAITING_PAYMENT" || s.status === "SUSPENDED";
  // As when paying: the extra memory on its machine, or the whole plan on one it can move to (moveIfFull).
  const planMb = planById(plan).ramGb * 1024;
  if (needsHost && !(await canSellMemory(planMb - heldMemoryMb(s), planMb, s.node)) && !(await canSellMemory(planMb))) {
    return { error: "soldOut" };
  }
  const server = await db.server.update({
    where: { id: s.id },
    data: {
      plan,
      memoryMb: planMb,
      paidUntil: new Date(start.getTime() + days * DAY),
      deletionWarnedAt: null,
      ...(planChanged && s.autoRenew && { autoRenew: false }),
      ...(needsHost && { status: "PROVISIONING" }),
    },
  });
  const until = server.paidUntil?.toISOString().slice(0, 10);
  console.info("admin plan change", server.id, s.plan, "->", plan, days, "days, paid until", until);
  await logServerEvent(server, "planChange", `${s.plan} → ${plan}, +${days} dni za darmo, do ${until}`);
  if (server.status === "PROVISIONING" && !(await provision(server))) return { error: "failed", server };
  return { server };
}

// A transfer sent before a long weekend arrives days later, long after its order
// has expired here, and a refused BLIK is often tried again: whatever became of an
// order, what it was for isn't deleted for this many days.
const PAYING_DAYS = 7;
const lately = (now: Date) => ({ gt: new Date(now.getTime() - PAYING_DAYS * DAY) });

/**
 * The servers that aren't deleted now, idle or unpaid: someone ordered something for
 * them lately, or wanted to and there was no plan left to sell, or an extra bought
 * on its own (the AI assistant, consoles, own domain) still has days left.
 */
async function keptServers(now: Date) {
  const soldOut = await db.refusal.findMany({ where: { kind: "upgradeSoldOut", createdAt: lately(now) }, select: { serverId: true } });
  return {
    OR: [
      { payments: { some: { createdAt: lately(now) } } },
      { id: { in: soldOut.flatMap((r) => r.serverId ?? []) } },
      { aiUntil: { gt: now } },
      { xboxUntil: { gt: now } },
      { domainUntil: { gt: now } },
    ],
  } satisfies Prisma.ServerWhereInput;
}
type Kept = Awaited<ReturnType<typeof keptServers>>;
/** Asked right before warning or deleting: an order may have come since the run began. */
const isKept = async (id: string, kept: Kept) => (await db.server.count({ where: { id, ...kept } })) > 0;

/**
 * Tells the owner their server will be deleted, and notes that they know. In this
 * order: a site restarted in between sends the email twice, and doesn't delete a
 * server its owner was never told about. Not noted if it was paid for or played on
 * meanwhile.
 */
async function warnOfDeletion(kind: "inactive" | "deletion", s: ServerWithOwner, deleteOn: Date, now: Date): Promise<boolean> {
  if (!(await sendPlanMail(kind, s, deleteOn))) return false;
  await db.server.updateMany({
    where: { id: s.id, plan: s.plan, paidUntil: s.paidUntil, lastPlayedAt: s.lastPlayedAt, deletionWarnedAt: null },
    data: { deletionWarnedAt: now },
  });
  return true;
}

// Many servers are due at the same midnight, and deleting one takes its machine a
// while: a few per machine in each run, so the runs stay short for everyone else.
const IDLE_DELETES_PER_MACHINE = 3;
// After this many failures the machine's other servers wait for the next run.
const MACHINE_FAILURES = 2;
// Since when each machine hasn't answered. A busy one misses a single answer now and
// then: only one silent for this long counts as down.
const silentSince = new Map<string, number>();
const MACHINE_DOWN_MS = 60 * 60 * 1000;

/**
 * Notes when players were last on each server (from the machines' stats), then
 * warns about and later deletes free servers nobody has used for FREE_IDLE_DAYS,
 * so they don't hold disk, ports and free slots for good.
 * Owners are first asked to come back after COMEBACK_DAYS (comeback.ts).
 */
async function deleteIdleFreeServers(now: Date, kept: Kept, result: { idleWarned: number; idleDeleted: number; comeback: number; startOffers: number }) {
  const stats = await agent.getStats().catch((err) => {
    console.error("idle free servers: no stats", err);
    return null;
  });
  // Without knowing who's playing, nobody is judged idle.
  if (!stats) return;
  const playing = stats.servers.filter((s) => (s.players ?? 0) > 0).map((s) => s.id);
  if (playing.length > 0) {
    await db.server.updateMany({ where: { id: { in: playing } }, data: { lastPlayedAt: now, comebackSentAt: null } });
    await db.server.updateMany({ where: { id: { in: playing }, plan: "FREE" }, data: { deletionWarnedAt: null } });
  }
  // A short visit is over before the next look, but the server is still up then. A
  // free one is only up because someone started it or joined, so that's a visit too.
  const started = new Map(stats.servers.map((s) => [s.id, Date.parse(s.startedAt ?? "")]));
  const up = await db.server.findMany({
    where: { id: { in: [...started.keys()].filter((id) => started.get(id)) }, plan: "FREE" },
    select: { id: true, lastPlayedAt: true },
  });
  for (const s of up) {
    const visit = newerVisit(s, [started.get(s.id)!], now);
    if (visit) await noteVisit(s.id, visit, now);
  }
  // A few days with nobody playing: ask the owner to come back (paid servers too).
  result.comeback += await sendComebackReminders(now, stats.unreachable).catch((err) => {
    console.error("comeback reminders failed", err);
    return 0;
  });
  // Servers that crashed: their owners hear about it (crashAlerts.ts).
  await tellCrashes(now, stats.servers).catch((err) => console.error("crash notices failed", err));
  // Someone keeps playing on a free server: offer them a cheaper first payment.
  result.startOffers += await startOffers(now, playing).catch((err) => {
    console.error("start offers failed", err);
    return 0;
  });
  // Nobody can come back to a server whose machine is down: when it answers again, there's still a day left.
  for (const { id } of nodes()) if (!stats.unreachable.includes(id)) silentSince.delete(id);
  for (const id of stats.unreachable) if (!silentSince.has(id)) silentSince.set(id, now.getTime());
  const down = [...silentSince.keys()].filter((id) => now.getTime() - silentSince.get(id)! >= MACHINE_DOWN_MS);
  const dayLeft = new Date(now.getTime() - (WARN_BEFORE_IDLE_DELETE_DAYS - 1) * DAY);
  await db.server.updateMany({ where: { plan: "FREE", node: { in: down }, deletionWarnedAt: { lt: dayLeft } }, data: { deletionWarnedAt: dayLeft } });
  // Warnings go out WARN_BEFORE_IDLE_DELETE_DAYS before the terms allow deleting.
  if (now.getTime() < FREE_IDLE_FROM.getTime() - WARN_BEFORE_IDLE_DELETE_DAYS * DAY) return;
  const idle = await db.server.findMany({
    where: {
      plan: "FREE",
      status: { in: ["RUNNING", "STOPPED", "SLEEPING", "PROVISIONING"] },
      lastPlayedAt: { lt: idleSince(now) },
      // Only a machine that answered can tell whether anyone played there.
      node: { in: nodes().map((n) => n.id).filter((id) => !stats.unreachable.includes(id)) },
    },
    include: OWNER,
  });
  // In any order, so two servers whose machine always fails on them don't hold up the rest for good.
  idle.sort(() => Math.random() - 0.5);
  const deleted = new Map<string, number>();
  const failed = new Map<string, number>();
  const count = (of: Map<string, number>, node: string) => of.set(node, (of.get(node) ?? 0) + 1);
  for (const s of idle) {
    if (s.deletionWarnedAt && idleDeletionDate(s, now) > now) continue;
    if ((deleted.get(s.node) ?? 0) >= IDLE_DELETES_PER_MACHINE || (failed.get(s.node) ?? 0) >= MACHINE_FAILURES) continue;
    try {
      const visit = await visitedSince(s, now);
      if (visit) {
        await noteVisit(s.id, visit, now);
        continue;
      }
      // Read again right before: played on, started, upgraded or paid for since the list was made, or being worked on?
      const still = await db.server.findFirst({
        where: { id: s.id, plan: "FREE", lastPlayedAt: s.lastPlayedAt, deletionWarnedAt: s.deletionWarnedAt, queuedAt: null },
      });
      if (!still || beingMoved(still) || adminWorking(still) || runningJob(s.id) || (await isKept(s.id, kept))) continue;
      if (!s.deletionWarnedAt) {
        if (await warnOfDeletion("inactive", s, idleDeletionDate(s, now), now)) result.idleWarned++;
        continue;
      }
      await destroyServer(s);
      console.info("deleted idle free server", s.id, "last played", s.lastPlayedAt.toISOString());
      count(deleted, s.node);
      result.idleDeleted++;
    } catch (err) {
      // Not knowing isn't the same as nobody having been there: the next run asks again.
      console.error("idle free server left for the next run", s.id, s.node, err);
      count(failed, s.node);
    }
  }
}

/** Puts a visit found after the fact on the server. One long ago puts its deletion off, but its owner's warning still holds. */
async function noteVisit(id: string, at: Date, now: Date) {
  await db.server.updateMany({
    where: { id, lastPlayedAt: { lt: at } },
    data: { lastPlayedAt: at, ...(at > idleSince(now) && { deletionWarnedAt: null }) },
  });
}

/**
 * When someone last used the free server after `lastPlayedAt`, or null. This job
 * looks every few minutes, so before a server is called idle its machine and its
 * history are asked for what it missed. Throws if the machine can't tell.
 */
async function visitedSince(server: Pick<Server, "id" | "node" | "lastPlayedAt">, now: Date): Promise<Date | null> {
  const { id } = server;
  const since = { gt: server.lastPlayedAt };
  const newest = { orderBy: { createdAt: "desc" }, select: { createdAt: true } } as const;
  const months = [monthOf(now)];
  while (months[0] > monthOf(new Date(now.getTime() - FREE_IDLE_DAYS * DAY))) months.unshift(previousMonth(months[0]));
  const missing = (err: unknown) => {
    if (err instanceof agent.AgentError && err.status === 404) return null;
    throw err;
  };
  const [event, state, log, ...summaries] = await Promise.all([
    // The owner or a friend did something in the panel, someone used the start link or
    // waited for room. A move takes away what its old machine knew, so it counts as well.
    db.serverEvent.findFirst({
      where: { serverId: id, createdAt: since, OR: [{ actor: { in: ["owner", "friend"] } }, { kind: { in: ["linkStart", "queued", "queueStart", "startFailed", "move"] } }] },
      ...newest,
    }),
    // Its last start, however short. No container: none to tell of.
    agent.getServerState(id).catch(missing),
    // A player it had no room to start for ("no room to wake <id>"), or whose start came to nothing.
    agent.readDiag(nodeById(server.node), `/diag/log?of=agent&lines=1&q=${encodeURIComponent(`wake ${id}|woke ${id}`)}`, 10_000).catch(missing),
    // The machine counts players every 30 seconds.
    ...months.map((month) => agent.getMonthSummary(id, month)),
  ]);
  const line = (log as { lines?: string[] } | null)?.lines?.at(-1);
  const starting = state?.stopReason === "queued"; // waiting its turn on a busy machine
  return newerVisit(
    server,
    [event?.createdAt.getTime() ?? 0, starting ? now.getTime() : Date.parse(state?.startedAt ?? ""), logLineTime(line), ...summaries.flatMap(summaryTimes)],
    now,
  );
}

/**
 * When a suspended server is deleted: at the end of the day KEEP_DAYS after its
 * paid period ended, and never sooner than WARN_BEFORE_DELETE_DAYS after its
 * owner was told (or, not told yet, after now).
 */
export function deletionDate(server: Pick<Server, "paidUntil" | "deletionWarnedAt">, now = new Date()) {
  const kept = (server.paidUntil?.getTime() ?? now.getTime()) + KEEP_DAYS * DAY;
  const toldAt = server.deletionWarnedAt?.getTime() ?? now.getTime();
  return endOfPolishDay(new Date(Math.max(kept, toldAt + WARN_BEFORE_DELETE_DAYS * DAY)));
}

/** Creates or rebuilds the container for the server's current plan. */
export async function provision(server: Server) {
  try {
    // Its machine may have no room left for the new plan: then it goes to one that has.
    const here = await moveIfFull(server);
    if (!here) return false; // being moved; the call moving it provisions it
    server = here;
    // Something on the machine may hold its port: then it gets the next free one.
    for (const busy = new Set<number>(); ; ) {
      try {
        // An unfinished test copy (src/lib/testCopy.ts) waits, stopped, until it's filled again.
        await agent.recreateServer(agentSpec(server), { keepStopped: server.testCopyUnfinished });
        break;
      } catch (err) {
        if (!agent.portInUse(err) || server.port === null || busy.size >= 5) throw err;
        busy.add(server.port);
        const moved = await changePort(server, busy);
        if (!moved) throw err;
        server = moved;
      }
    }
    await db.server.update({ where: { id: server.id }, data: { status: server.testCopyUnfinished ? "STOPPED" : "RUNNING", pluginsPending: false } });
    return true;
  } catch (err) {
    // Left in PROVISIONING; the billing job retries.
    console.error("provision failed", server.id, err);
    return false;
  }
}

export async function markPayment(sessionId: string, status: "FAILED" | "EXPIRED") {
  await db.payment.updateMany({ where: { stripeSessionId: sessionId, status: "PENDING" }, data: { status } });
}

// Checkouts made with Stripe test keys: no real money moved.
export const TEST_PAYMENTS = { stripeSessionId: { startsWith: "cs_test_" } } satisfies Prisma.PaymentWhereInput;

/**
 * Everything but test payments. A bare `NOT: TEST_PAYMENTS` isn't enough: payments without a Stripe session (BLIK and
 * transfers through CashBill, automatic renewals) have null there, and in SQL NOT of a null match drops the row.
 */
export const REAL_PAYMENTS = { OR: [{ stripeSessionId: null }, { NOT: TEST_PAYMENTS }] } satisfies Prisma.PaymentWhereInput;
// What the admin may delete: test payments and ones that never went through.
// Real paid (or still open) payments stay in the history for the accounts.
export const REMOVABLE_PAYMENTS = {
  OR: [TEST_PAYMENTS, { status: { in: ["FAILED", "EXPIRED"] } }],
} satisfies Prisma.PaymentWhereInput;

export function isTestPayment(p: Pick<Payment, "stripeSessionId">) {
  return !!p.stripeSessionId?.startsWith("cs_test_");
}

export function isRemovablePayment(p: Pick<Payment, "stripeSessionId" | "status">) {
  return isTestPayment(p) || p.status === "FAILED" || p.status === "EXPIRED";
}

/** Periodic housekeeping, run by /api/cron/billing. */
// Old enough that no creation or move (at most 2 hours) is still working on it.
const LEFTOVER_AFTER_MS = 6 * 60 * 60_000;

/**
 * Removes containers the site no longer knows on a machine: left by a creation
 * that failed half-way, or a moved server's stopped old copy. A stopped one
 * still holds its ports, which a new server would be given, so its start fails.
 * Only the container goes; its files stay on the disk.
 */
export async function removeLeftoverContainers(now = new Date()) {
  const home = new Map((await db.server.findMany({ select: { id: true, node: true } })).map((s) => [s.id, s.node]));
  let removed = 0;
  for (const node of nodes()) {
    const list = await agent.listContainers(node).catch((err) => {
      console.error(`containers on ${node.id} not listed`, err);
      return [];
    });
    for (const c of list) {
      if (now.getTime() - c.created * 1000 < LEFTOVER_AFTER_MS) continue;
      const at = home.get(c.id);
      if (at === node.id || (at !== undefined && c.state === "running")) continue;
      try {
        await agent.removeContainer(c.id, node);
        console.log(`removed leftover container of ${c.id} on ${node.id} (${at ? `server is on ${at}` : "no such server"})`);
        removed++;
      } catch (err) {
        console.error(`leftover container ${c.id} on ${node.id} not removed`, err);
      }
    }
  }
  return removed;
}

export async function runBillingJob(now = new Date()) {
  const result = { renewed: 0, xboxStopped: 0, adBoostsEnded: 0, domainsStopped: 0, suspended: 0, reminded: 0, warned: 0, deleted: 0, idleWarned: 0, idleDeleted: 0, comeback: 0, startOffers: 0, abandoned: 0, provisioned: 0, leftovers: 0, queueStarted: 0, botHandedOver: 0, chatTold: 0, paymentHelp: 0 };
  const onHost: ServerStatus[] = ["RUNNING", "STOPPED", "PROVISIONING"];

  // The help chat first: people wait there, and machines that don't answer can hold up the rest.
  try {
    const chats = await catchUpChats(now);
    result.botHandedOver = chats.handedOver;
    result.chatTold = chats.told;
  } catch (err) {
    console.error("help chat not caught up", err);
  }

  // A machine that stopped answering or runs out of disk: the admins get a notification.
  await checkMachines(now).catch((err) => console.error("machines not checked", err));

  // Free servers waiting for room: start those that fit now.
  result.queueStarted = await startQueued(now).catch((err) => {
    console.error("queued starts failed", err);
    return 0;
  });

  // Checkouts left unpaid for a while: ask the customer if they need help (paymentHelp.ts).
  result.paymentHelp = await autoPaymentHelp(now).catch((err) => {
    console.error("automatic payment help failed", err);
    return 0;
  });

  // Our own films put up for Metricool: gone a day after they were published (promoFiles.ts).
  await cleanPromoFiles(now.getTime()).catch((err) => console.error("promo files not cleaned", err));

  // The admin's Hytale sign-in lapses after 30 days unused (hytale.ts).
  await keepHytaleAlive().catch((err) => console.error("hytale keep-alive failed", err));

  // Card renewals still on the old prices: tell the owner once what comes next (priceChange.ts).
  await notifyPriceChange(now).catch((err) => console.error("price change notices failed", err));

  // Auto-renewing servers whose period ends within a day: charge the saved card.
  result.renewed = await renewDueServers(now).catch((err) => {
    console.error("automatic renewals failed", err);
    return 0;
  });

  // A free server's bought console joining has run out.
  result.xboxStopped = await stopExpiredXbox(now).catch((err) => {
    console.error("expired console joining not stopped", err);
    return 0;
  });

  // A free server's reward for watched ads has run out.
  result.adBoostsEnded = await endAdBoosts(now).catch((err) => {
    console.error("ad rewards not ended", err);
    return 0;
  });

  // A free server's bought own domain has run out.
  result.domainsStopped = await stopExpiredDomains(now).catch((err) => {
    console.error("expired own domains not stopped", err);
    return 0;
  });

  // Paid period over: stop the server but keep its world.
  const expired = await db.server.findMany({
    where: { plan: { not: "FREE" }, paidUntil: { lt: now }, status: { in: onHost } },
    include: OWNER,
  });
  // A machine that doesn't answer must not hold up everyone else's reminders and
  // renewals below: its servers wait for the next run, five minutes later.
  const silent = new Set<string>();
  for (const s of expired) {
    if (silent.has(s.node)) continue;
    try {
      await agent.stopServer(s.id, "suspended");
    } catch (err) {
      // 404: it has no container, so there is nothing to stop.
      if (!(err instanceof agent.AgentError && err.status === 404)) {
        console.error("expired server not stopped", s.id, s.node, err);
        if (err instanceof agent.AgentError && err.status === 503) silent.add(s.node);
        continue;
      }
    }
    // Unless it was renewed meanwhile, or another run got here first.
    const { count } = await db.server.updateMany({
      where: { id: s.id, paidUntil: { lt: now }, status: { in: onHost } },
      data: { status: "SUSPENDED" },
    });
    if (count === 0) continue;
    result.suspended++;
    await logServerEvent(s, "suspended", `opłacony do ${s.paidUntil?.toISOString().slice(0, 10)}`, { system: true });
    await sendPlanMail("suspended", s);
  }

  // A paid period ends in a few days: remind the owner, once per period.
  // Servers that renew by themselves are only told if the charge fails (renewal.ts).
  const ending = await db.server.findMany({
    where: {
      plan: { not: "FREE" },
      autoRenew: false,
      deleteAt: null,
      status: { in: onHost },
      paidUntil: { gt: now, lte: new Date(now.getTime() + REMIND_BEFORE_DAYS * DAY) },
    },
    include: OWNER,
  });
  for (const s of ending) {
    if (s.reminderSentFor?.getTime() === s.paidUntil!.getTime()) continue;
    // Its automatic renewal just failed: that email already said the same.
    if (s.renewTriedFor?.getTime() === s.paidUntil!.getTime()) continue;
    // Claim it first, so overlapping runs don't both send; give it back if sending fails.
    const claim = await db.server.updateMany({
      where: { id: s.id, paidUntil: s.paidUntil, OR: [{ reminderSentFor: null }, { reminderSentFor: { not: s.paidUntil } }] },
      data: { reminderSentFor: s.paidUntil },
    });
    if (claim.count === 0) continue;
    // With a one-off code for a fifth off extending it (renewCode.ts); not for an admin's test server.
    const code = s.adminTest ? null : await issueRenewCode(s.id, now).catch((err) => (console.error("renewal code not made", s.id, err), null));
    const extra: Record<string, string> = code
      ? { code: code.code, n: String(RENEW_CODE_DISCOUNT), codeUntil: code.until.toISOString() }
      : {};
    if (await sendPlanMail("reminder", s, undefined, extra)) result.reminded++;
    else await db.server.updateMany({ where: { id: s.id, reminderSentFor: s.paidUntil }, data: { reminderSentFor: s.reminderSentFor } });
  }

  // Deleted by their owner, who had a few days to take it back.
  const unwanted = await db.server.findMany({ where: { deleteAt: { lte: now } } });
  for (const s of unwanted) {
    // Not if they took it back meanwhile, or ordered something for it after deleting it.
    const asked = new Date(s.deleteAt!.getTime() - DELETE_UNDO_DAYS * DAY);
    const orders = { AND: [{ createdAt: { gt: asked } }, { createdAt: lately(now) }] };
    if (!(await db.server.count({ where: { id: s.id, deleteAt: { lte: now }, payments: { none: orders } } }))) continue;
    try {
      await destroyServer(s);
      console.info("deleted server its owner deleted", s.id);
      result.deleted++;
    } catch (err) {
      console.error("deleting a server its owner deleted failed", s.id, err);
    }
  }

  // Someone is paying for a server its owner was warned about: it stays, and is
  // warned about anew once that's over.
  const kept = await keptServers(now);
  await db.server.updateMany({ where: { deletionWarnedAt: { not: null }, ...kept }, data: { deletionWarnedAt: null } });

  // Suspended for long: the owner is warned, and a few days later the server is
  // deleted with its world and backups (the terms keep them KEEP_DAYS).
  const stale = await db.server.findMany({
    where: {
      status: "SUSPENDED",
      paidUntil: { lt: new Date(now.getTime() - (KEEP_DAYS - WARN_BEFORE_DELETE_DAYS) * DAY) },
    },
    include: OWNER,
  });
  for (const s of stale) {
    if (await isKept(s.id, kept)) continue;
    if (!s.deletionWarnedAt) {
      if (await warnOfDeletion("deletion", s, deletionDate(s, now), now)) result.warned++;
      continue;
    }
    if (deletionDate(s, now) > now) continue;
    if (!(await db.server.count({ where: { id: s.id, status: "SUSPENDED" } }))) continue;
    try {
      await destroyServer(s);
      console.info("deleted suspended server", s.id, "paid until", s.paidUntil?.toISOString());
      result.deleted++;
    } catch (err) {
      console.error("deleting suspended server failed", s.id, err);
    }
  }

  await deleteIdleFreeServers(now, kept, result).catch((err) => console.error("idle free servers not checked", err));

  // Servers created for a payment that never happened free their port and address.
  // Someone may be paying right now: one with an open checkout waits until that one ends.
  const abandoned = await db.server.deleteMany({
    where: { status: "AWAITING_PAYMENT", createdAt: { lt: new Date(now.getTime() - DAY) }, payments: { none: { status: "PENDING" } } },
  });
  result.abandoned = abandoned.count;

  // Paid (or free) servers whose container couldn't be created yet.
  const stuck = await db.server.findMany({
    where: { status: "PROVISIONING", updatedAt: { lt: new Date(now.getTime() - 60_000) } },
  });
  for (const s of stuck) if (await provision(s)) result.provisioned++;

  await db.payment.updateMany({
    where: { status: "PENDING", createdAt: { lt: new Date(now.getTime() - DAY) } },
    data: { status: "EXPIRED" },
  });

  result.leftovers = await removeLeftoverContainers(now).catch((err) => {
    console.error("leftover containers not checked", err);
    return 0;
  });

  // Every server's disk limit and own domain, so the agents have them all.
  await syncDiskLimits().catch((err) => console.error("disk limits not sent", err));
  await syncPeerRoutes().catch((err) => console.error("peer routes not sent", err));
  await syncHostAliases().catch((err) => console.error("host aliases not sent", err));
  return result;
}
