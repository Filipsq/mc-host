"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CHIP_IN_MAX, CHIP_IN_MIN, canChipIn, chipInByToken, chipInsOn, paidFarAhead, startChipIn } from "@/lib/chipIn";
import { clientIp, hit, isLimited } from "@/lib/rateLimit";
import { getPreferences } from "@/i18n/server";
import type { Messages } from "@/i18n/messages";

export type ChipInState = { error?: keyof Messages["chipIn"]["errors"]; values?: Record<string, string> };

const TRIES = { max: 15, windowMs: 60 * 60_000 };

const schema = z.object({
  amount: z.coerce.number().int().min(CHIP_IN_MIN).max(CHIP_IN_MAX),
  name: z.string().trim().min(1).max(30).regex(/^[^\p{C}<>]+$/u),
  email: z.string().trim().toLowerCase().email().max(200),
});

export async function chipInAction(token: string, _: ChipInState, form: FormData): Promise<ChipInState> {
  const values = { amount: String(form.get("amount") ?? ""), name: String(form.get("name") ?? ""), email: String(form.get("email") ?? "") };
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0] as "amount" | "name" | "email";
    return { error: field, values };
  }
  if (form.get("consent") !== "on") return { error: "consent", values };
  const server = await chipInByToken(token);
  if (!server || !chipInsOn() || !canChipIn(server) || paidFarAhead(server)) return { error: "closed", values };
  const key = `chipin:${clientIp(await headers())}`;
  if (isLimited(key, TRIES.max, TRIES.windowMs)) return { error: "tooMany", values };
  hit(key);
  const { locale } = await getPreferences();
  let url: string;
  try {
    url = await startChipIn(server, { name: parsed.data.name, email: parsed.data.email, zloty: parsed.data.amount }, locale);
  } catch (err) {
    console.error("chip-in checkout failed", err);
    return { error: "unavailable", values };
  }
  redirect(url);
}
