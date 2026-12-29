"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { settleChat, unsettleChat } from "@/lib/support";
import { botConfigured, setBotSwitch } from "@/lib/supportBotState";

/** Switches the support bot (OpenBot) on or off for while an admin is on the site, or while none is. */
export async function setSupportBotAction(which: "whenOnline" | "whenOffline", on: boolean) {
  await requireAdmin();
  if (which !== "whenOnline" && which !== "whenOffline") return;
  if (on && !botConfigured()) return;
  await setBotSwitch(which, !!on);
  revalidatePath("/admin/support");
}

/**
 * The admin's "Załatwione": this user's chat needs no answer, so it stops waiting.
 * `lastMessageAt` is the newest message the page showed, as an ISO time.
 */
export async function settleChatAction(userId: string, lastMessageAt: string) {
  await requireAdmin();
  await settleChat(String(userId), new Date(lastMessageAt));
  // The menu's number changes too.
  revalidatePath("/admin", "layout");
}

/** The admin's "Jednak czeka": this user's chat does need an answer. */
export async function unsettleChatAction(userId: string) {
  await requireAdmin();
  await unsettleChat(String(userId));
  revalidatePath("/admin", "layout");
}
