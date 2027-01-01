import "server-only";
import { randomBytes } from "node:crypto";
import type { ChipIn, Server } from "@prisma/client";
import type { Locale } from "@/i18n/config";
import { defaultLocale, isLocale } from "@/i18n/config";
import { format, messages } from "@/i18n/messages";
import { monthlyWithAddons, serverAddons } from "./addons";
import { BRAND_NAME } from "./brand";
import { cashbillEnabled, createCashbillPayment } from "./cashbill";
import { db } from "./db";
import { buttonMail, sendMail } from "./mail";
import { formatPrice } from "./plans";
import { censor } from "./profanity";
import { sendPush } from "./push";
import { siteUrl } from "./site";

// "Zrzutka": the owner of a paid server turns on a link, and anyone who has it
// adds a few złoty with BLIK or a transfer, without an account. There's no goal
// and nothing is held: each payment at once buys time on the plan the server
// has, as much as it's worth at the 30-day price. BLIK and transfers go through
// CashBill, so it's in złoty only.

export const CHIP_IN_MIN = 5;
export const CHIP_IN_MAX = 200;
export const CHIP_IN_AMOUNTS = [5, 10, 20, 50];
/** A server can be paid this far ahead by chipping in. */
const AHEAD_MS = 365 * 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

export const chipInsOn = () => cashbillEnabled("PLN");

/** How much time an amount (grosze) buys on the server's plan and add-ons. */
export function chipInMs(server: Pick<Server, "plan" | "addons">, grosze: number) {
  return Math.round((grosze / 100 / monthlyWithAddons(server.plan, serverAddons(server), "PLN")) * MONTH_MS);
}

type Fits = Pick<Server, "plan" | "status" | "deleteAt" | "paidUntil">;

/** Paid servers only, running or suspended: a free one would be suspended when a few złoty ran out. */
export const canChipIn = (s: Fits) => s.plan !== "FREE" && s.status !== "AWAITING_PAYMENT" && !s.deleteAt;
export const paidFarAhead = (s: Fits, now = new Date()) => !!s.paidUntil && s.paidUntil.getTime() - now.getTime() > AHEAD_MS;

export const newChipInToken = () => randomBytes(9).toString("base64url");
export const chipInUrl = (token: string) => `${siteUrl()}/zrzutka/${token}`;

export const chipInByToken = (token: string) =>
  /^[\w-]{12}$/.test(token) ? db.server.findUnique({ where: { chipInToken: token } }) : null;

/** Makes the payment and CashBill's page for it; returns the page's address. */
export async function startChipIn(server: Server, by: { name: string; email: string; zloty: number }, locale: Locale) {
  const amount = by.zloty * 100;
  const payment = await db.payment.create({
    data: {
      userId: server.ownerId,
      serverId: server.id,
      plan: server.plan,
      days: 0,
      amount,
      currency: "PLN",
      startConsent: true,
      paysafecard: true,
      addons: serverAddons(server),
      chipIn: { create: { serverId: server.id, name: by.name, email: by.email, locale, amount } },
    },
  });
  const t = messages[locale].chipIn;
  const cb = await createCashbillPayment(payment, {
    title: format(t.productName, { brand: BRAND_NAME, server: server.name }),
    returnUrl: `${chipInUrl(server.chipInToken!)}?wplata=${payment.id}`,
    email: by.email,
  });
  await db.payment.update({ where: { id: payment.id }, data: { cashbillId: cb.id } });
  return cb.url;
}

/** Thanks the payer by email and tells the owner on their phone. Never throws. */
export async function tellChipIn(chipIn: ChipIn, server: Server & { owner: { locale: string } }) {
  const vars = (locale: Locale) => ({
    name: censor(chipIn.name),
    server: server.name,
    amount: formatPrice(chipIn.amount / 100, "PLN", locale),
    date: server.paidUntil!.toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }),
    brand: BRAND_NAME,
    contact: `${siteUrl()}/kontakt`,
  });
  const owner = isLocale(server.owner.locale) ? server.owner.locale : defaultLocale;
  const o = messages[owner].chipIn.push;
  await sendPush([server.ownerId], {
    title: format(o.title, vars(owner)),
    body: format(o.body, vars(owner)),
    url: `${siteUrl()}/dashboard/servers/${server.id}/billing`,
  });
  const payer = isLocale(chipIn.locale) ? chipIn.locale : defaultLocale;
  const m = messages[payer].chipIn.mail;
  await sendMail(
    buttonMail({
      kind: "plan",
      to: chipIn.email,
      subject: format(m.subject, vars(payer)),
      paragraphs: m.paragraphs.map((p) => format(p, vars(payer))),
      button: m.button,
      url: server.chipInToken ? chipInUrl(server.chipInToken) : siteUrl(),
      footer: format(m.footer, vars(payer)),
    }),
  ).catch((err) => console.error("[mail] chip-in thanks failed", chipIn.id, err));
}
