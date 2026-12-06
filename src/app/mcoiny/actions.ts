"use server";

import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { BRAND_NAME } from "@/lib/brand";
import { cleanNick, mcoinPack } from "@/lib/mcoinPacks";
import { mcoinShopOn, startMcoinCheckout } from "@/lib/mcoins";
import { payMethod } from "@/lib/payMethod";
import { getMessages, getPreferences } from "@/i18n/server";
import { format, type Messages } from "@/i18n/messages";

export type BuyMcoinsState = { error?: keyof Messages["mcoins"]["errors"] };

/** Pays for a mcoin pack; the order is ready to take in game once the payment is confirmed (fulfillMcoinPurchase). */
export async function buyMcoinsAction(_: BuyMcoinsState, form: FormData): Promise<BuyMcoinsState> {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  if (!mcoinShopOn()) return { error: "off" };
  const pack = mcoinPack(String(form.get("pack") ?? ""));
  if (!pack) return { error: "invalidPack" };
  const nick = cleanNick(String(form.get("nick") ?? ""));
  if (!nick) return { error: "invalidNick" };
  if (form.get("consent") !== "on") return { error: "consentRequired" };
  const [{ locale }, t] = await Promise.all([getPreferences(), getMessages()]);
  let url: string;
  try {
    url = await startMcoinCheckout({
      user: { id: session.user.id, email: session.user.email ?? "" },
      pack,
      nick,
      locale,
      productName: `${BRAND_NAME}: ${format(t.mcoins.productName, { n: pack.mcoins, nick })}`,
      method: payMethod(form),
    });
  } catch (err) {
    console.error("mcoin checkout failed", err);
    return { error: "paymentsUnavailable" };
  }
  redirect(url);
}
