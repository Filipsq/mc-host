"use server";

import { logServerEvent } from "@/lib/serverEvents";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin";
import { REMOVABLE_PAYMENTS, TEST_PAYMENTS, adminChangePlan, giftDays, syncDiskLimits } from "@/lib/billing";
import { db } from "@/lib/db";
import { ANNOUNCEMENT_MAX, sayOnAllServers, setAnnouncement } from "@/lib/announcement";
import { applyToHost, destroyServer, moveServer, onHost, syncHostAliases } from "@/lib/servers";
import { ADDONS, MAIN_ADDRESS, addonFits, addonList, hasMainAddress, hasOwnDomain } from "@/lib/addons";
import { xboxAllowed } from "@/lib/xbox";
import * as agent from "@/lib/agent";
import { nodes } from "@/lib/nodes";
import { requiredArch } from "@/lib/terraria";
import { stripeTestMode } from "@/lib/stripe";
import { makeUpForTestPayment, untoldCustomers } from "@/lib/testPayments";
import { getPreferences } from "@/i18n/server";
import { createAdminResetLink } from "@/lib/passwordReset";
import { PLAYERS_MAX } from "@/lib/settings";
import { sendPaymentHelp } from "@/lib/paymentHelp";
import { deleteAccount } from "@/lib/accountDeletion";
import type { DeleteAccountState } from "@/components/DeleteAccountForm";
import { startServerAction } from "@/app/dashboard/servers/actions";
import { creditPercent, giftCredit } from "@/lib/assistant";
import { newDeployKey } from "@/lib/deployKey";
import { startTestCopy, type TestCopyError } from "@/lib/testCopy";
import { PAYMENT_PERIODS, parseDay } from "@/lib/machinePayments";

export type GiftState = { error?: "invalid" | "free" | "soldOut" | "failed"; days?: number; date?: string };

/** Extends a paid server's period for free (see giftDays). */
export async function giftDaysAction(id: string, _: GiftState, form: FormData): Promise<GiftState> {
  await requireAdmin();
  const days = Number(form.get("days"));
  if (!Number.isInteger(days) || days < 1 || days > 365) return { error: "invalid" };
  const { error, server } = await giftDays(id, days);
  revalidatePath(`/admin/servers/${id}`);
  const { locale } = await getPreferences();
  const date = server?.paidUntil?.toLocaleString(locale, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw" });
  return { error, days, date };
}

export type PlanChangeState = { error?: "invalid" | "noDays" | "soldOut" | "failed"; plan?: string; date?: string };

const ADMIN_PLANS = ["STARTER", "STANDARD", "PRO", "MAX"] as const;

/** Switches any server, a free one too, to a paid plan for free (see adminChangePlan). */
export async function adminChangePlanAction(id: string, _: PlanChangeState, form: FormData): Promise<PlanChangeState> {
  await requireAdmin();
  const plan = ADMIN_PLANS.find((p) => p === form.get("plan"));
  const days = Number(form.get("days"));
  if (!plan || !Number.isInteger(days) || days < 0 || days > 365) return { error: "invalid" };
  const { error, server } = await adminChangePlan(id, plan, days);
  revalidatePath(`/admin/servers/${id}`);
  const { locale } = await getPreferences();
  const date = server?.paidUntil?.toLocaleString(locale, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw" });
  return { error, plan, date };
}

export async function deleteServerAdminAction(id: string): Promise<{ error?: "failed" }> {
  await requireAdmin();
  const server = await db.server.findUnique({ where: { id }, select: { id: true } });
  if (server) {
    try {
      await destroyServer(server);
    } catch (err) {
      console.error("admin: delete failed", id, err);
      return { error: "failed" };
    }
    console.info("admin deleted server", id);
  }
  redirect("/admin/servers");
}

/** Deletes a customer's whole account with its servers (src/lib/accountDeletion.ts), once its email is typed again. */
export async function deleteAccountAdminAction(userId: string, _: DeleteAccountState, form: FormData): Promise<DeleteAccountState> {
  const session = await requireAdmin();
  const user = await db.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user) return { error: "missing" };
  if (String(form.get("email") ?? "").trim().toLowerCase() !== user.email.toLowerCase()) return { error: "email" };
  let result;
  try {
    result = await deleteAccount(userId);
  } catch (err) {
    console.error("admin: account deletion failed", userId, err);
    return { error: "failed" };
  }
  if (result === "serverFailed" || result === "admin" || result === "missing") return { error: result };
  console.info("admin deleted account", userId, result, "by", session.user?.id);
  revalidatePath("/admin/users");
  redirect("/admin/users");
}

export type SlotsState = { error?: "invalid" | "failed"; saved?: boolean };

/** Gives a server more (or fewer) player slots than its plan, without changing its RAM. Empty: the plan's limit. */
export async function playerSlotsAction(id: string, _: SlotsState, form: FormData): Promise<SlotsState> {
  await requireAdmin();
  const raw = String(form.get("slots") ?? "").trim();
  const slots = raw === "" ? null : Number(raw);
  if (slots !== null && (!Number.isInteger(slots) || slots < 1 || slots > PLAYERS_MAX)) return { error: "invalid" };
  const server = await db.server.update({ where: { id }, data: { playerSlots: slots } }).catch(() => null);
  if (!server) return { error: "invalid" };
  console.info("admin set player slots", id, slots);
  await logServerEvent(server, "slots", slots === null ? "jak w planie" : String(slots));
  revalidatePath(`/admin/servers/${id}`);
  if (onHost(server)) {
    try {
      await applyToHost(server);
    } catch (err) {
      console.error("admin: slots not applied", id, err);
      return { error: "failed" };
    }
  }
  return { saved: true };
}

export type AiLimitState = { error?: "invalid"; percent?: number };

/** Adds a share of the AI assistant's limit without a payment (Fiq asked 2026-12-25: one plugin ate half of a customer's). */
export async function aiLimitAction(id: string, _: AiLimitState, form: FormData): Promise<AiLimitState> {
  await requireAdmin();
  const percent = Number(form.get("percent"));
  const before = await db.server.findUnique({ where: { id } });
  if (!before || !Number.isInteger(percent) || percent < 1 || percent > 500) return { error: "invalid" };
  const { add, data } = giftCredit(before, percent);
  // Added, not set: the assistant may be spending from it right now.
  const server = await db.server.update({ where: { id }, data: { ...data, aiCreditUsd: { increment: add } } });
  console.info("admin added assistant limit", id, percent);
  await logServerEvent(server, "aiLimit", `+${percent}%`);
  revalidatePath(`/admin/servers/${id}`);
  return { percent: creditPercent(server) };
}

export type AddonsState = { error?: "free" | "failed"; saved?: boolean };

/**
 * Turns a paid server's add-ons on or off without a payment (Fiq asked 2026-12-18:
 * a customer paid for one that didn't show). Renewals then charge for those on.
 */
export async function adminAddonsAction(id: string, _: AddonsState, form: FormData): Promise<AddonsState> {
  await requireAdmin();
  const before = await db.server.findUnique({ where: { id } });
  if (!before) return { error: "failed" };
  if (before.plan === "FREE") return { error: "free" };
  const addons = addonList(ADDONS.filter((a) => form.get(a) === "on" && addonFits(a, before.edition)));
  const server = await db.server.update({ where: { id }, data: { addons } });
  console.info("admin set add-ons", id, addons);
  await logServerEvent(server, "addons", addons.join(", ") || "brak");
  revalidatePath(`/admin/servers/${id}`);
  try {
    await syncDiskLimits();
    await syncHostAliases();
    // Without console joining any more: the broadcaster goes, as after a renewal without it.
    if (server.xbox && !xboxAllowed(server)) {
      await db.server.update({ where: { id }, data: { xbox: false } });
      await agent.disableXbox(id).catch((err) => console.error("xbox not stopped", id, err));
    }
    // More backups kept is the container's setting, so it's rebuilt.
    if (before.addons.includes("backups") !== addons.includes("backups") && onHost(server)) await applyToHost(server);
  } catch (err) {
    console.error("admin: add-ons not applied", id, err);
    return { error: "failed" };
  }
  return { saved: true };
}

export type MoveState = { error?: "invalid" | "failed"; moved?: string };

/** Moves a server, stopped, with its files and backups, to another machine (to take load off a full one). */
export async function moveServerAdminAction(id: string, _: MoveState, form: FormData): Promise<MoveState> {
  await requireAdmin();
  const to = nodes().find((n) => n.id === form.get("node"));
  const server = await db.server.findUnique({ where: { id } });
  if (!server || !to || to.id === server.node) return { error: "invalid" };
  const arch = requiredArch(server);
  if (arch && to.arch && to.arch !== arch) return { error: "invalid" };
  if (to.memoryLimitMb > 0 && server.memoryMb > to.memoryLimitMb) return { error: "invalid" };
  const moved = await moveServer(server, to.id);
  revalidatePath(`/admin/servers/${id}`);
  if (!moved) return { error: "failed" };
  console.info("admin moved server", id, "to", to.id);
  // Only its files went over: build its container there, stopped, so Start works.
  await applyToHost(moved).catch((err) => console.error("admin: container not built after move", id, err));
  return { moved: to.id };
}

export type RebuildState = { rebuilt?: number; failed?: number };

/**
 * Rebuilds the container of every Bedrock and crossplay server, on one machine
 * or ("") on all, so they take the agent's newest Bedrock setup (NetherNet, and
 * the address players' games are sent to). Running ones restart; stopped and
 * sleeping ones get it on their next start.
 */
export async function rebuildBedrockAction(node: string): Promise<RebuildState> {
  await requireAdmin();
  if (node !== "" && !nodes().some((n) => n.id === node)) return { rebuilt: 0, failed: 0 };
  const servers = await db.server.findMany({
    where: { OR: [{ edition: "BEDROCK" }, { edition: "JAVA", crossplay: true }], ...(node && { node }) },
  });
  let rebuilt = 0;
  let failed = 0;
  // One at a time, so the machines aren't restarting them all at once.
  for (const server of servers.filter(onHost)) {
    try {
      await applyToHost(server);
      rebuilt++;
    } catch (err) {
      console.error("admin: Bedrock rebuild failed", server.id, err);
      failed++;
    }
  }
  console.info("admin rebuilt Bedrock and crossplay servers", node || "everywhere", rebuilt, "failed", failed);
  return { rebuilt, failed };
}

/** Deletes one test, failed or expired payment from the history. */
export async function deletePaymentAction(id: string) {
  await requireAdmin();
  const { count } = await db.payment.deleteMany({ where: { AND: [{ id }, REMOVABLE_PAYMENTS] } });
  if (count > 0) console.info("admin deleted payment", id);
  revalidatePath("/admin", "layout");
}

/** Deletes every payment made with Stripe test keys. */
export async function deleteTestPaymentsAction() {
  await requireAdmin();
  // They're the only record of whose payment didn't go through, until everyone is told.
  if ((await untoldCustomers()).length > 0) return;
  const { count } = await db.payment.deleteMany({ where: TEST_PAYMENTS });
  console.info("admin deleted test payments", count);
  revalidatePath("/admin", "layout");
}

/**
 * Tells one customer (or, without an id, every one not told yet) that their
 * test payment took no money, and makes up for it (src/lib/testPayments.ts).
 * Only on the live keys: the email asks them to pay again.
 */
export async function apologizeForTestPaymentsAction(userId?: string) {
  await requireAdmin();
  if (stripeTestMode()) return;
  const ids = userId ? [userId] : (await untoldCustomers()).map((u) => u.id);
  let told = 0;
  for (const id of ids) if (await makeUpForTestPayment(id)) told++;
  console.info("admin sent test payment apologies", told);
  revalidatePath("/admin", "layout");
}

export type AnnouncementState = { error?: "tooLong"; saved?: boolean; cleared?: boolean; sent?: number };

/** Saves the site-wide notice, and with "inGame" also says it on every server that's on. */
export async function saveAnnouncementAction(_: AnnouncementState, form: FormData): Promise<AnnouncementState> {
  await requireAdmin();
  const text = String(form.get("text") ?? "").trim();
  if (text.length > ANNOUNCEMENT_MAX) return { error: "tooLong" };
  await setAnnouncement(text);
  revalidatePath("/", "layout");
  console.info("admin set announcement", JSON.stringify(text));
  if (!text) return { cleared: true };
  const sent = form.get("inGame") === "on" ? await sayOnAllServers(text) : undefined;
  return { saved: true, sent };
}

/** A one-time link to set a new password, for the admin to send the customer when the email doesn't arrive. */
export async function resetLinkAdminAction(userId: string): Promise<{ url?: string; error?: "failed" }> {
  await requireAdmin();
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
  if (!user) return { error: "failed" };
  const url = await createAdminResetLink(user.id);
  console.log(`[admin] password link created for ${user.email}`);
  return { url };
}

const COST_CURRENCIES = ["EUR", "PLN"] as const;

/**
 * Saves each machine's price, whether it was typed with VAT, how long one payment covers, the next payment day
 * and the provider's name for it. An empty price forgets the machine.
 */
export async function saveMachineCostsAction(form: FormData) {
  await requireAdmin();
  for (const node of nodes()) {
    const raw = String(form.get(`amount_${node.id}`) ?? "").replace(/\s/g, "").replace(",", ".");
    const currency = String(form.get(`currency_${node.id}`));
    if (!raw) {
      await db.machineCost.deleteMany({ where: { node: node.id } });
      continue;
    }
    const amount = Math.round(Number(raw) * 100);
    if (!Number.isFinite(amount) || amount < 0 || amount > 10_000_000) continue;
    if (!(COST_CURRENCIES as readonly string[]).includes(currency)) continue;
    const gross = form.get(`gross_${node.id}`) === "on";
    const period = Number(form.get(`period_${node.id}`));
    const periodMonths = (PAYMENT_PERIODS as readonly number[]).includes(period) ? period : 1;
    const nextPayment = parseDay(String(form.get(`next_${node.id}`) ?? "").trim());
    const label = String(form.get(`label_${node.id}`) ?? "").trim().slice(0, 60) || null;
    const data = { amount, currency, gross, periodMonths, nextPayment, label };
    await db.machineCost.upsert({ where: { node: node.id }, create: { node: node.id, ...data }, update: data });
  }
  revalidatePath("/admin");
}

/** Asks the buyer of an unfinished payment, in the chat and by email, if they need help paying (paymentHelp.ts). */
export async function paymentHelpAction(paymentId: string) {
  const session = await requireAdmin();
  const result = await sendPaymentHelp(paymentId, session.user!.id!);
  console.info("admin payment help", paymentId, result);
  revalidatePath("/admin", "layout");
}

export type RestartResult = "started" | "queued" | "full" | "failed";

/**
 * Starts crashed servers again, one after another, e.g. after an update that
 * fixes what stopped them. The same start as the owner's Uruchom (the agent's
 * fixes run on every start); admins may start any server.
 */
export async function restartCrashedAction(ids: string[]): Promise<Record<string, RestartResult>> {
  await requireAdmin();
  const out: Record<string, RestartResult> = {};
  for (const id of ids.slice(0, 100)) {
    try {
      const r = await startServerAction(id);
      out[id] = r.queued ? "queued" : r.error === "full" || r.error === "fullPaid" ? "full" : r.error ? "failed" : "started";
    } catch (err) {
      console.error("admin: restart after crash failed", id, err);
      out[id] = "failed";
    }
  }
  revalidatePath("/admin");
  return out;
}

export type DeployKeyState = { key?: string; removed?: boolean; error?: "failed" };

/** Makes a new deploy key for the server (src/lib/deployKey.ts), dropping the old one. Shown once. */
export async function createDeployKeyAction(id: string): Promise<DeployKeyState> {
  await requireAdmin();
  const { key, hash } = newDeployKey(id);
  const server = await db.server.update({ where: { id }, data: { deployKeyHash: hash } }).catch(() => null);
  if (!server) return { error: "failed" };
  console.info("admin made a deploy key", id);
  await logServerEvent(server, "settings", "nowy klucz do wgrywania");
  revalidatePath(`/admin/servers/${id}`);
  return { key };
}

/** Takes the server's deploy key away: scripts with it stop working at once. */
export async function removeDeployKeyAction(id: string): Promise<DeployKeyState> {
  await requireAdmin();
  const server = await db.server.update({ where: { id }, data: { deployKeyHash: null } }).catch(() => null);
  if (!server) return { error: "failed" };
  console.info("admin removed a deploy key", id);
  await logServerEvent(server, "settings", "usunięty klucz do wgrywania");
  revalidatePath(`/admin/servers/${id}`);
  return { removed: true };
}

export type MainAddressState = { error?: "ownDomain" | "failed"; on?: boolean };

/**
 * Leads players who type our own domain (mchosting.pl) to this server, or to
 * none again (Fiq, 2026-12-29). Only one server has it, so it's taken from the
 * one before. The server's <name>.mchosting.pl address works all the same.
 */
export async function mainAddressAction(id: string, on: boolean): Promise<MainAddressState> {
  await requireAdmin();
  const server = await db.server.findUnique({ where: { id } });
  if (!server || server.edition !== "JAVA" || !server.subdomain) return { error: "failed" };
  // The owner's own domain sits in the same place and may be paid for.
  if (on && server.customDomain && hasOwnDomain(server) && !hasMainAddress(server)) return { error: "ownDomain" };
  const off = { where: { customDomain: MAIN_ADDRESS, ...(!on && { id }) }, data: { customDomain: null } };
  try {
    await db.$transaction(async (tx) => {
      await tx.server.updateMany(off);
      if (on) await tx.server.update({ where: { id }, data: { customDomain: MAIN_ADDRESS } });
    });
  } catch (err) {
    console.error("admin: main address not set", id, err);
    return { error: "failed" };
  }
  console.info("admin set the main address", id, on);
  // Missed by a machine now, it's sent again with the billing job, every 5 minutes.
  await syncHostAliases().catch((err) => console.error("host aliases not sent", err));
  await logServerEvent(server, "domain", on ? MAIN_ADDRESS : "usunięta");
  revalidatePath("/admin/servers", "layout");
  revalidatePath("/dashboard/servers", "layout");
  return { on };
}

/**
 * Makes a private copy of the admin's own server to try changes on, or fills the one it
 * has anew (src/lib/testCopy.ts), and opens the copy's panel, which shows how far it is.
 */
export async function testCopyAction(id: string): Promise<{ error: TestCopyError }> {
  const session = await requireAdmin();
  const server = await db.server.findUnique({ where: { id } });
  if (!server) return { error: "notPossible" };
  const copy = await startTestCopy(server, session.user.id);
  if ("error" in copy) return copy;
  console.info("admin copies server", id, "to", copy.id);
  revalidatePath(`/admin/servers/${id}`);
  redirect(`/dashboard/servers/${copy.id}`);
}

/** For a customer who lost their phone and backup codes. */
export async function turnOffTwoFactorAdminAction(userId: string) {
  await requireAdmin();
  await db.user.updateMany({
    where: { id: userId, admin: false },
    data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpBackupCodes: [] },
  });
  revalidatePath(`/admin/users/${userId}`);
}
