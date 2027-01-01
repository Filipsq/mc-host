"use server";

import { MOTD_RAW_MAX, motdVisible } from "@/lib/motd";
import { change, logServerEvent } from "@/lib/serverEvents";
import { isRenewCodeFor } from "@/lib/renewCode";
import { cookies } from "next/headers";
import { hit, isLimited } from "@/lib/rateLimit";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma, type AiLevel, type Plan, type Server, type ServerStatus } from "@prisma/client";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import * as agent from "@/lib/agent";
import { nextBackupBytes, survivesNewBackup } from "@/lib/backupRules";
import {
  getLiveState,
  agentSpec,
  applyToHost,
  changePort,
  setNode,
  createServerRecord,
  DELETE_UNDO_DAYS,
  deletesLater,
  destroyServer,
  noteUse,
  getOwnedServer,
  isValidSubdomain,
  onHost,
  roomyFirst,
  startElsewhere,
  beingMoved,
  buildAndStart,
  startOnFreePort,
  syncHostAliases,
  syncPeerRoutes,
  worldTooNew,
  wrongContainer,
} from "@/lib/servers";
import { MAIN_NODE } from "@/lib/nodes";
import { allows, getServerAccess, type ServerNeed } from "@/lib/access";
import { canStartByLink, serverByStartToken } from "@/lib/startLink";
import { adminWorking } from "@/lib/adminWork";
import { JobFailed, jobBlocks, startJob, wantsBackup } from "@/lib/serverJob";
import { isTestCopy, restoreTestCopy } from "@/lib/testCopy";
import { planById } from "@/lib/plans";
import { startCheckout, syncDiskLimits } from "@/lib/billing";
import { payMethod } from "@/lib/payMethod";
import { sendPlanMail } from "@/lib/planMail";
import { biggerPlans, canUpgrade, upgradeCost } from "@/lib/upgrade";
import { ADDON_SPECS, DOMAIN_DAYS, addonCost, addonFits, addonList, backupsFor, canBuyAddons, diskGbFor, domainPaidFor, hasMainAddress, serverAddons, type AddonId } from "@/lib/addons";
import { PERIOD_DAYS, type PeriodDays } from "@/lib/periods";
import { canSellMemory, heldMemoryMb, rankNodes } from "@/lib/capacity";
import { logRefusal } from "@/lib/refusals";
import { isAdmin } from "@/lib/admin";
import { FREE_STARTER_DAYS, checkCreatorCode, giveBackFreeStarter, takeFreeStarter } from "@/lib/creator";
import { seasonalPromo } from "@/lib/seasonal";
import { redeemGift, usableGift } from "@/lib/gifts";
import { GIFT_COOKIE } from "@/lib/giftCookie";
import {
  DIFFICULTIES,
  GAME_MODES,
  MOD_DEFAULT_VERSION,
  MOTD_MAX,
  SPAWN_PROTECTION_MAX,
  VIEW_DISTANCE_MIN,
  viewDistanceDefault,
  viewDistanceMax,
  serverPlayerLimit,
  WHITELIST_MAX,
  isValidPlayerName,
  parsePlayers,
} from "@/lib/settings";
import { activeLevel, nextWorldName, randomSeed } from "@/lib/worlds";
import { AD_WATCHES_PER_DAY, AD_WINDOW_MS, adBoostAfterWatch } from "@/lib/adReward";
import { undoSnapshot } from "@/lib/undoChange";
import { CURATED_PACKS, LOADER_NAMES, MODPACK_MIN_PLAN, MOD_LOADERS, forgeLoader, isModLoader, planAtLeast, planForRam } from "@/lib/modpacks";
import { fitAddonsToVersion, offeredLoaderVersions, offeredVersions, readyGameVersion } from "@/lib/addonVersions";
import { loaderBuilds, loaderPin, pickableLoader, pinnedLoader } from "@/lib/loaderVersions";
import { canChangeFiles } from "@/lib/files";
import { forgetServerIcon, iconVersion, isServerIcon } from "@/lib/serverIcon";
import { settingsForm } from "@/lib/settingsForm";
import { GAME_IDS, gameById } from "@/lib/games";
import { canHubLink, hubLinkKeys } from "@/lib/hubLink";
import { KNOWN_PLUGINS, PLUGIN_SETS, parsePins, pinEntry, addonType, canCrossplay, canRunNonPremium, ourLoginRuns, isProjectId, pluginIds, setFits, supportsPlugins, type KnownPlugin } from "@/lib/plugins";
import { XBOX_DAYS, XBOX_PRICE, takesBedrockPlayers } from "@/lib/xbox";
import { getPluginInfos, uninstallableProjects } from "@/lib/modrinth";
import { type PackChoice, packFields, packNamed, resolvePackChoice } from "@/lib/packChoice";
import { OTHER_GAME_MIN_PLAN, VALHEIM_PRESETS, isMinecraft, isOtherGame, valheimPasswordOk } from "@/lib/otherGames";
import { DESCRIPTION_MAX, aiEnabled } from "@/lib/ai";
import { ASSISTANT_DAYS, ASSISTANT_TOPUPS, assistantLevel, assistantPaid, levelsToBuy, parseLevel } from "@/lib/assistant";
import { SERVER_PASSWORD, TERRARIA_KINDS, TMOD_MIN_PLAN, requiredArch, WORLD_DIFFICULTIES, WORLD_SEED, WORLD_SIZES } from "@/lib/terraria";
import { getMessages, getPreferences } from "@/i18n/server";
import type { Currency } from "@/i18n/config";
import { format, type Messages } from "@/i18n/messages";

export type ServerErrorCode = keyof Messages["server"]["errors"];
export type CreateServerState = { error?: ServerErrorCode; values?: Record<string, string> };

const DAY = 24 * 60 * 60 * 1000;

// What redeeming a gift on a new server can fail with that the form explains.
const GIFT_FORM_ERRORS = { giftInvalid: 1, giftUsed: 1, giftExpired: 1, giftUnpaid: 1, soldOut: 1 } as const;

const planField = z.enum(["FREE", "STARTER", "STANDARD", "PRO", "MAX"]);
const daysField = z.coerce
  .number()
  .refine((d): d is PeriodDays => (PERIOD_DAYS as readonly number[]).includes(d))
  .transform((d) => d as PeriodDays);

const createSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N} _-]{3,32}$/u),
  edition: z.enum(["JAVA", "BEDROCK", "TERRARIA", "VALHEIM", "HYTALE"]),
  plan: planField,
  days: daysField,
  subdomain: z.string().trim().toLowerCase().optional(),
  game: z.enum(GAME_IDS).default("survival"),
  pack: z.string().optional(), // a curated pack's slug, "custom" for packLink, or "curseforge:<slug>" (or "curseforge" with cfPack)
  packLink: z.string().max(300).optional(),
  cfPack: z.string().max(64).optional(), // a CurseForge pack's slug, from the home page

  // For the "mods" game: which loader, on which Minecraft version.
  loader: z.enum(MOD_LOADERS).default("fabric"),
  modVersion: z.string().max(20).optional(),
  // For Paper games: the Minecraft version picked (Najnowsza unless one is).
  version: z.string().max(20).optional(),
  // Settings and extra plugins the AI creator picked; otherwise the defaults.
  gameMode: z.enum(GAME_MODES).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  pvp: z.enum(["on", "off"]).optional(),
  motd: z.string().trim().max(MOTD_MAX).optional(),
  extraPlugins: z.string().max(500).optional(), // comma-separated KNOWN_PLUGINS keys
  nonPremium: z.literal("on").optional(),
  crossplay: z.literal("on").optional(),

  // Terraria: the server's type and its world, which is made on the first start.
  terrariaKind: z.enum(TERRARIA_KINDS).default("vanilla"),
  worldSize: z.enum(WORLD_SIZES).default("medium"),
  worldDifficulty: z.enum(WORLD_DIFFICULTIES).default("classic"),
  seed: z.string().trim().max(100).default(""),
  password: z.string().max(100).default(""),

  // Valheim: the world's difficulty preset (its password is the field above).
  valheimPreset: z.enum(VALHEIM_PRESETS).default("normal"),
});

const MODPACK_PLAN_ERRORS = {
  FREE: "modpackPaidOnly",
  STARTER: "modpackPaidOnly",
  STANDARD: "modpackNeedsStandard",
  PRO: "modpackNeedsPro",
  MAX: "modpackNeedsMax",
} as const satisfies Record<Plan, ServerErrorCode>;

async function requireUser() {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");
  return { id: session.user.id, email: session.user.email ?? "" };
}

async function checkoutUrl(
  user: { id: string; email: string },
  server: { id: string; name: string; status: string },
  plan: z.infer<typeof planField>,
  days: PeriodDays,
  autoRenew = false,
  addons: AddonId[] = [],
  creatorId?: string,
  promoCode?: string,
  adminTest = false,
  renewCode?: string,
  method: "card" | "cashbill" = "cashbill",
  withAi?: AiLevel,
) {
  const [{ locale, currency }, t] = await Promise.all([getPreferences(), getMessages()]);
  // Emails about this payment go out in the language it was made in.
  await db.user.updateMany({ where: { id: user.id }, data: { locale } });
  return startCheckout({
    user,
    server,
    plan,
    days,
    currency,
    locale,
    productName: format(t.billing.productName, { plan: t.plans[plan], server: server.name, days }),
    // Both checkout forms require the start-now consent before getting here.
    startConsent: true,
    autoRenew,
    addons,
    creatorId,
    promoCode,
    adminTest,
    renewCode,
    method,
    ...(withAi && { withAi: assistantOrder(withAi, currency) }),
  });
}

/** ASSISTANT_DAYS of the AI assistant at a level, with its budget (src/lib/assistant.ts). */
function assistantOrder(level: AiLevel, currency: Currency) {
  const { price, creditUsd } = assistantLevel(level);
  return { days: ASSISTANT_DAYS, amount: price[currency], level, creditUsd };
}

/** An admin's free test purchase (the "0 zł" button): only on their own test servers (Server.adminTest), never on a customer's. */
async function adminTestBuy(form: FormData, server: { adminTest: boolean }, userId: string) {
  return form.get("adminTest") === "on" && server.adminTest && (await isAdmin(userId));
}

/** Add-ons ticked in a form: none on the free plan, and the own domain only for Java (players of other games join by IP and port). */
function formAddons(form: FormData, plan: Plan, edition: string) {
  if (plan === "FREE") return [];
  return addonList(form.getAll("addons").map(String)).filter((a) => addonFits(a, edition));
}

/** An address for a server made without one, like serwer-k3x9qa. */
function randomAddress() {
  const chars = "abcdefghijkmnpqrstuvwxyz23456789";
  let tail = "";
  for (let i = 0; i < 6; i++) tail += chars[Math.floor(Math.random() * chars.length)];
  return `serwer-${tail}`;
}

export async function createServerAction(_: CreateServerState, form: FormData): Promise<CreateServerState> {
  const me = await requireUser();
  // An admin making the server on a customer's account (admin user page): it's theirs, nothing to pay.
  const forUserId = String(form.get("forUser") ?? "").trim();
  const forUser =
    forUserId && (await isAdmin(me.id)) ? await db.user.findUnique({ where: { id: forUserId }, select: { id: true, email: true } }) : null;
  if (forUserId && !forUser) return { error: "invalidPlan", values: Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])) };
  const user = forUser ?? me;
  const values = Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)]));
  // Several ticked add-ons share a name; kept together so the form can come back with them.
  values.addons = form.getAll("addons").map(String).join(",");
  // Name and address may be left empty so the server can be made in one tap; both can be changed later.
  const input = { ...values };
  if (!input.name?.trim()) input.name = (await getMessages()).server.defaultName;
  if (!input.subdomain?.trim()) input.subdomain = randomAddress();
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0].path[0];
    const error =
      field === "edition" ? "invalidEdition" : field === "name" ? "invalidName" : field === "game" ? "invalidKind" : "invalidPlan";
    return { error, values };
  }
  const { name, edition, plan, days } = parsed.data;
  const addons = formAddons(form, plan, edition);
  // A hyphen left at the end when someone pressed Enter mid-typing.
  const subdomain = edition === "JAVA" ? (parsed.data.subdomain ?? "").replace(/-+$/, "") : null;
  if (subdomain !== null && !isValidSubdomain(subdomain)) return { error: "invalidSubdomain", values };
  const terraria = edition === "TERRARIA";
  if (terraria && parsed.data.seed && !WORLD_SEED.test(parsed.data.seed)) return { error: "invalidSeed", values };
  if (terraria && parsed.data.password && !SERVER_PASSWORD.test(parsed.data.password)) return { error: "invalidPassword", values };
  const valheim = edition === "VALHEIM";
  if (valheim && !valheimPasswordOk(parsed.data.password, name)) return { error: "invalidValheimPassword", values };
  // Valheim and Hytale need a paid plan with enough memory.
  if (isOtherGame(edition) && !planAtLeast(plan, OTHER_GAME_MIN_PLAN[edition])) return { error: "otherGamePlan", values };

  // An admin's test server: any plan, without paying, to try things out.
  const adminTest = !forUser && form.get("adminTest") === "on" && (await isAdmin(user.id));
  // Made by an admin: a paid plan runs free for the chosen days (a trial), then renews like any other.
  const byAdmin = !!forUser;
  if (!adminTest && !byAdmin && plan === "FREE" && (await db.server.count({ where: { ownerId: user.id, plan: "FREE", adminTest: false } }))) {
    return { error: "freeLimit", values };
  }
  // A free Starter earned with the creator code: paid for FREE_STARTER_DAYS already, without add-ons.
  // A gift code (gifts.ts): the gift's plan, paid for with it once the server exists.
  const giftCode = adminTest || byAdmin ? "" : String(form.get("giftCode") ?? "").trim();
  if (giftCode) {
    const found = await usableGift(giftCode);
    if ("error" in found) return { error: found.error, values };
    if (found.gift.plan !== plan) return { error: "giftPlan", values };
  }
  const freeStarter = !adminTest && !byAdmin && !giftCode && form.get("freeStarter") === "on";
  if (freeStarter && plan !== "STARTER") return { error: "freeStarterPlan", values };
  const paying = plan !== "FREE" && !adminTest && !byAdmin && !freeStarter && !giftCode;
  if (paying && form.get("startNow") !== "on") return { error: "consentRequired", values };
  // Someone's creator code: a tenth off this first payment, and the server counts for them.
  // Seasonal codes share the same field.
  const code = paying ? String(form.get("creatorCode") ?? "").trim() : "";
  const promoCode = seasonalPromo(code)?.code;
  const creator = code && !promoCode ? await checkCreatorCode(code, user.id) : null;
  if (creator && "error" in creator) return { error: creator.error, values };

  // "Utwórz z AI": the AI assistant comes with the server and builds it from the description once paid.
  // Paid plans pay for it with the plan; any other server gets the assistant's page to buy it there.
  const aiTask =
    aiEnabled() && isMinecraft(edition) && !byAdmin && form.get("withAssistant") === "on"
      ? String(form.get("aiTask") ?? "").trim().slice(0, DESCRIPTION_MAX)
      : "";

  // Bedrock and Terraria have no ready games or mod packs here.
  const game = gameById(edition === "JAVA" ? parsed.data.game : "survival");
  // Mods run on the loader the owner picked, on a version it supports.
  const kind = isOtherGame(edition) ? "vanilla" : terraria ? parsed.data.terrariaKind : game.id === "mods" ? parsed.data.loader : game.kind;
  const modVersion =
    game.id === "mods"
      ? (await offeredLoaderVersions(parsed.data.loader)).find((v) => v === parsed.data.modVersion) ?? MOD_DEFAULT_VERSION
      : null;
  // A Paper game on the version picked, when it's one offered for it. "Najnowsza" stays the default,
  // unless the game's own plugins aren't out for it yet: then the newest version they all run on.
  const pickedVersion =
    edition === "JAVA" && game.id !== "mods" && parsed.data.version && parsed.data.version !== "LATEST"
      ? ((await offeredVersions(kind)).find((v) => v === parsed.data.version) ?? null)
      : null;
  const paperVersion = pickedVersion ?? ("version" in game ? null : await readyGameVersion(kind, pluginIds(game.plugins)));
  // tModLoader needs more memory than the free plan has, and an x86 machine (rankNodes below).
  const tmod = terraria && kind === "tmodloader";
  if (tmod && !planAtLeast(plan, TMOD_MIN_PLAN)) return { error: "tmodPaidOnly", values };
  if (kind === "modpack") {
    if (!packNamed(parsed.data)) return { error: "modpackLink", values };
    const curated = CURATED_PACKS.find((p) => p.slug === parsed.data.pack);
    const minPlan = curated ? planForRam(curated.ramGb) : MODPACK_MIN_PLAN;
    if (!planAtLeast(plan, minPlan)) return { error: MODPACK_PLAN_ERRORS[minPlan], values };
  }

  const memoryMb = planById(plan).ramGb * 1024;
  // Admins may go over the sales limit to test buying; a plan still has to fit on the machine.
  // A customer's server made by an admin is a real sale, so it needs room to sell.
  const extraMb = !byAdmin && (await isAdmin(user.id)) ? 0 : memoryMb;
  // The machine it goes on: the one with the most room (paid plans need room to sell).
  // Bedrock and tModLoader need an x86 machine.
  let candidates = await rankNodes(memoryMb, plan === "FREE" ? 0 : extraMb, undefined, requiredArch({ edition, kind }));
  // A free server goes where it can really start now, not only where the fewest plans are sold.
  if (plan === "FREE") candidates = await roomyFirst(candidates);
  const node = candidates[0];
  if (!node) {
    await logRefusal("createSoldOut", { plan, userId: user.id });
    return { error: "soldOut", values };
  }

  // Pin the pack's current version, so players know exactly which one to install.
  let pack: PackChoice | null = null;
  if (kind === "modpack") {
    const resolved = await resolvePackChoice(parsed.data);
    if (typeof resolved === "string") return { error: resolved, values };
    // A CurseForge pack's size is only known now.
    const minPlan = resolved.ramGb ? planForRam(resolved.ramGb) : MODPACK_MIN_PLAN;
    if (!planAtLeast(plan, minPlan)) return { error: MODPACK_PLAN_ERRORS[minPlan], values };
    pack = resolved;
  }

  // Each unpaid order holds an address and a port for a day.
  if (paying && !adminTest && (await db.server.count({ where: { ownerId: user.id, status: "AWAITING_PAYMENT" } })) >= UNPAID_MAX) {
    return { error: "tooManyUnpaid", values };
  }

  let server = await createServerRecord({
    ownerId: user.id,
    node,
    name,
    edition,
    subdomain,
    plan,
    memoryMb,
    kind,
    plugins: edition === "JAVA" ? pluginIds(startingPlugins(game.plugins, kind, parsed.data.extraPlugins)) : [],
    ...(parsed.data.gameMode && isMinecraft(edition) && { gameMode: parsed.data.gameMode }),
    ...(parsed.data.difficulty && isMinecraft(edition) && { difficulty: parsed.data.difficulty }),
    ...(valheim && { difficulty: parsed.data.valheimPreset, serverPassword: parsed.data.password }),
    ...(terraria && {
      difficulty: parsed.data.worldDifficulty,
      levelType: parsed.data.worldSize,
      levelSeed: parsed.data.seed || null,
      serverPassword: parsed.data.password || null,
    }),
    ...(parsed.data.motd && isMinecraft(edition) && { motd: parsed.data.motd }),
    ...(edition === "JAVA" && parsed.data.pvp && { pvp: parsed.data.pvp === "on" }),
    onlineMode: !(
      parsed.data.nonPremium === "on" &&
      canRunNonPremium({ edition, kind, version: pack?.gameVersion ?? modVersion ?? paperVersion ?? "LATEST", modpackLoader: pack?.loader })
    ),
    crossplay: parsed.data.crossplay === "on" && canCrossplay({ edition, kind, version: modVersion ?? paperVersion ?? "LATEST" }),
    ...("version" in game && { version: game.version }),
    ...(modVersion && { version: modVersion }),
    ...(paperVersion && { version: paperVersion }),
    ...(pack && { version: pack.gameVersion, ...packFields(pack) }),
    // Paid servers are only created on the game host once Stripe confirms payment (or the gift code pays).
    status: paying || giftCode ? "AWAITING_PAYMENT" : "PROVISIONING",
    ...(adminTest && { adminTest, addons, ...(plan !== "FREE" && { paidUntil: new Date(Date.now() + days * DAY) }) }),
    ...(freeStarter && { paidUntil: new Date(Date.now() + FREE_STARTER_DAYS * DAY) }),
    ...(byAdmin && { addons, ...(plan !== "FREE" && { paidUntil: new Date(Date.now() + days * DAY) }) }),
    ...(creator && { creatorId: creator.creatorId }),
    ...(promoCode && { promoCode }),
    ...(aiTask && { aiTask }),
  });
  if (server === "subdomainTaken") return { error: "subdomainTaken", values };
  if (!server) return { error: "noPorts", values };
  // Taken only now the server exists, and given back if it can't start below.
  if (freeStarter && !(await takeFreeStarter(user.id))) {
    await db.server.delete({ where: { id: server.id } });
    return { error: "noFreeStarter", values };
  }
  // On another machine, Java players reach it through the main machine's router.
  if (server.node !== MAIN_NODE) await syncPeerRoutes().catch((err) => console.error("peer routes not sent", err));

  if (giftCode) {
    // Room was found above; the code pays as a payment would, which starts the server.
    let error: string | undefined;
    try {
      error = (await redeemGift(giftCode, user.id, server, { checkRoom: false })).error;
    } catch {
      error = "agentUnavailable";
    }
    if (error) {
      const applied = await db.server.count({ where: { id: server.id, status: { not: "AWAITING_PAYMENT" } } });
      if (!applied) {
        await db.server.delete({ where: { id: server.id } });
        return { error: (error in GIFT_FORM_ERRORS ? error : "agentUnavailable") as ServerErrorCode, values };
      }
    }
    (await cookies()).delete(GIFT_COOKIE);
    redirect(aiTask ? `/dashboard/servers/${server.id}/asystent` : `/dashboard/servers/${server.id}?prezent=ok`);
  }

  if (paying) {
    let url: string;
    try {
      url = await checkoutUrl(user, server, plan, days, false, addons, creator?.creatorId, promoCode, false, undefined, payMethod(form), aiTask ? (parseLevel(form.get("assistantLevel")) ?? "STANDARD") : undefined);
    } catch (err) {
      console.error("checkout failed", server.id, err);
      await db.server.delete({ where: { id: server.id } });
      return { error: "paymentsUnavailable", values };
    }
    redirect(url);
  }

  const busy = new Set<number>();
  for (let next = 1; ; next++) {
    try {
      await agent.createServer(agentSpec(server));
      break;
    } catch (err) {
      if (!agent.isFull(err)) console.error("create server failed", server.id, err);
      // Clean up anything half-created so the user can try again.
      await agent.deleteServer(server.id).catch(() => {});
      // Something on the machine holds the port (every new server would get it): take the next one.
      if (agent.portInUse(err) && server.port !== null && busy.size < 5) {
        busy.add(server.port);
        const moved = await changePort(server, busy);
        if (moved) {
          server = moved;
          next--;
          continue;
        }
      }
      // That machine has no free server's worth of memory awake right now: try the next one.
      const nextNode: Server | null = agent.isFull(err) && next < candidates.length ? await setNode(server, candidates[next]) : null;
      if (nextNode) {
        server = nextNode;
        agent.forgetServerNode(server.id);
        await syncPeerRoutes().catch((err) => console.error("peer routes not sent", err));
        continue;
      }
      await db.server.delete({ where: { id: server.id } });
      if (freeStarter) await giveBackFreeStarter(user.id);
      await logRefusal(agent.isFull(err) ? "createFull" : "createFailed", { plan, userId: user.id, node: server.node });
      return { error: agent.isFull(err) ? "full" : "agentUnavailable", values };
    }
  }

  const running = await db.server.update({ where: { id: server.id }, data: { status: "RUNNING" }, include: { owner: { select: { email: true, locale: true } } } });
  if (byAdmin) {
    console.info("admin", me.id, "made server", server.id, "for", user.id, plan, plan === "FREE" ? "" : `${days} days`);
    await sendPlanMail(plan === "FREE" ? "adminCreatedFree" : "adminCreated", running);
    if (addons.length) {
      await syncDiskLimits().catch((err) => console.error("disk limits not sent", err));
      await syncHostAliases().catch((err) => console.error("host aliases not sent", err));
    }
  }
  redirect(`/dashboard/servers/${server.id}${aiTask ? "/asystent" : ""}`);
}

/** The game's own plugins plus known extras that fit this kind of server (none without Paper). */
function startingPlugins(base: readonly KnownPlugin[], kind: string, extra: string | undefined): KnownPlugin[] {
  if (!supportsPlugins({ edition: "JAVA", kind })) return [];
  const islandOnly = new Set<string>(PLUGIN_SETS.filter((s) => !setFits(s, kind)).flatMap((s) => s.plugins));
  const extras = (extra ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter((p): p is KnownPlugin => p in KNOWN_PLUGINS && !islandOnly.has(p));
  return [...new Set([...base, ...extras])];
}

export type CheckoutState = { error?: ServerErrorCode };

/** Servers one person may have waiting for their first payment. */
const UNPAID_MAX = 3;

const checkoutSchema = z.object({ plan: planField.exclude(["FREE"]), days: daysField });

/** Pays for a server: first payment, renewal, or plan change. */
export async function checkoutAction(id: string, _: CheckoutState, form: FormData): Promise<CheckoutState> {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server) redirect("/dashboard");
  const parsed = checkoutSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "invalidPlan" };
  const adminTest = await adminTestBuy(form, server, user.id);
  if (!adminTest && form.get("startNow") !== "on") return { error: "consentRequired" };
  // The server's renewal code (renewCode.ts), typed or filled in from the reminder's link.
  const renewCode = adminTest ? "" : String(form.get("renewCode") ?? "").trim();
  if (renewCode && !isRenewCodeFor(server, renewCode)) return { error: "renewCodeInvalid" };
  // Renewing the same plan needs nothing new; an upgrade only needs the difference.
  // Admins may go over the sales limit to test buying, as when creating a server.
  const planMb = planById(parsed.data.plan).ramGb * 1024;
  const extraMb = (await isAdmin(user.id)) ? 0 : planMb - heldMemoryMb(server);
  // Its own machine may be full: then the whole plan has to fit on another, where it moves once paid for (moveIfFull).
  if (!(await canSellMemory(extraMb, planMb, server.node)) && !(await canSellMemory(planMb))) {
    await logRefusal("upgradeSoldOut", { plan: parsed.data.plan, userId: user.id, serverId: server.id, node: server.node });
    return { error: "soldOut" };
  }

  let url: string;
  try {
    url = await checkoutUrl(
      user,
      server,
      parsed.data.plan,
      parsed.data.days,
      form.get("autoRenew") === "on",
      formAddons(form, parsed.data.plan, server.edition),
      // The first payment of a server made with a creator code, paid here after the first checkout was left.
      server.status === "AWAITING_PAYMENT" ? (server.creatorId ?? undefined) : undefined,
      // Likewise the seasonal code, while the event lasts (startCheckout checks).
      server.status === "AWAITING_PAYMENT" ? (server.promoCode ?? undefined) : undefined,
      adminTest,
      renewCode || undefined,
      payMethod(form),
    );
  } catch (err) {
    console.error("checkout failed", server.id, err);
    return { error: "paymentsUnavailable" };
  }
  redirect(url);
}

const upgradeSchema = z.object({ plan: planField.exclude(["FREE"]) });

/** Moves a paid server to a bigger plan for the rest of its period, paying only the difference (upgrade.ts). */
export async function upgradeAction(id: string, _: CheckoutState, form: FormData): Promise<CheckoutState> {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server) redirect("/dashboard");
  // Free, expired or unpaid: a whole period is bought on the billing page instead.
  if (!canUpgrade(server)) redirect(`/dashboard/servers/${server.id}/billing`);
  const parsed = upgradeSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success || !biggerPlans(server.plan).some((p) => p.id === parsed.data.plan)) return { error: "invalidPlan" };
  const adminTest = await adminTestBuy(form, server, user.id);
  if (!adminTest && form.get("startNow") !== "on") return { error: "consentRequired" };
  // As for a plan change: the extra memory here, or the whole plan on a machine it can move to.
  const planMb = planById(parsed.data.plan).ramGb * 1024;
  const extraMb = (await isAdmin(user.id)) ? 0 : planMb - heldMemoryMb(server);
  if (!(await canSellMemory(extraMb, planMb, server.node)) && !(await canSellMemory(planMb))) {
    await logRefusal("upgradeSoldOut", { plan: parsed.data.plan, userId: user.id, serverId: server.id, node: server.node });
    return { error: "soldOut" };
  }

  const [{ locale, currency }, t] = await Promise.all([getPreferences(), getMessages()]);
  const { amount } = upgradeCost(server.plan, parsed.data.plan, server.paidUntil!, currency);
  let url: string;
  try {
    await db.user.updateMany({ where: { id: user.id }, data: { locale } });
    url = await startCheckout({
      user,
      server,
      plan: parsed.data.plan,
      days: 0,
      currency,
      locale,
      productName: format(t.upgrade.productName, { from: t.plans[server.plan], to: t.plans[parsed.data.plan], server: server.name }),
      startConsent: true,
      upgrade: { from: server.plan, amount, until: server.paidUntil! },
      adminTest,
      // The add-ons stay; only the plan's difference is paid.
      addons: serverAddons(server),
      method: payMethod(form),
    });
  } catch (err) {
    console.error("upgrade checkout failed", server.id, err);
    return { error: "paymentsUnavailable" };
  }
  redirect(url);
}

/** Buys add-ons for the rest of the paid period, paying their share of the time left (addonCost in addons.ts). */
export async function buyAddonsAction(id: string, _: CheckoutState, form: FormData): Promise<CheckoutState> {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server) redirect("/dashboard");
  if (!canBuyAddons(server)) redirect(`/dashboard/servers/${server.id}/billing`);
  const have = serverAddons(server);
  const added = formAddons(form, server.plan, server.edition).filter((a) => !have.includes(a));
  if (added.length === 0) return { error: "noAddons" };
  const adminTest = await adminTestBuy(form, server, user.id);
  if (!adminTest && form.get("startNow") !== "on") return { error: "consentRequired" };

  const [{ locale, currency }, t] = await Promise.all([getPreferences(), getMessages()]);
  const { amount } = addonCost(added, server.paidUntil!, currency);
  let url: string;
  try {
    await db.user.updateMany({ where: { id: user.id }, data: { locale } });
    url = await startCheckout({
      user,
      server,
      plan: server.plan,
      days: 0,
      currency,
      locale,
      productName: format(t.paidAddons.productName, { list: added.map((a) => t.paidAddons.names[a]).join(", "), server: server.name }),
      startConsent: true,
      addons: [...have, ...added],
      addonsOnly: { amount, until: server.paidUntil! },
      adminTest,
      method: payMethod(form),
    });
  } catch (err) {
    console.error("add-ons checkout failed", server.id, err);
    return { error: "paymentsUnavailable" };
  }
  redirect(url);
}

/** Buys XBOX_DAYS of console joining for a free server (src/lib/xbox.ts). */
export async function buyXboxAction(id: string, _: CheckoutState, form: FormData): Promise<CheckoutState> {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server) redirect("/dashboard");
  if (!takesBedrockPlayers(server) || server.plan !== "FREE") redirect(`/dashboard/servers/${server.id}/xbox`);
  const adminTest = await adminTestBuy(form, server, user.id);
  if (!adminTest && form.get("startNow") !== "on") return { error: "consentRequired" };

  const [{ locale, currency }, t] = await Promise.all([getPreferences(), getMessages()]);
  let url: string;
  try {
    await db.user.updateMany({ where: { id: user.id }, data: { locale } });
    url = await startCheckout({
      user,
      server,
      plan: server.plan,
      days: 0,
      currency,
      locale,
      productName: format(t.xbox.productName, { days: XBOX_DAYS, server: server.name }),
      startConsent: true,
      xbox: { days: XBOX_DAYS, amount: XBOX_PRICE[currency] },
      adminTest,
      method: payMethod(form),
    });
  } catch (err) {
    console.error("console joining checkout failed", server.id, err);
    return { error: "paymentsUnavailable" };
  }
  redirect(url);
}

/** Buys DOMAIN_DAYS of an own domain for a free Java server (src/lib/addons.ts). */
export async function buyDomainAction(id: string, _: CheckoutState, form: FormData): Promise<CheckoutState> {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server) redirect("/dashboard");
  if (server.edition !== "JAVA" || server.plan !== "FREE") redirect(`/dashboard/servers/${server.id}/addons`);
  const adminTest = await adminTestBuy(form, server, user.id);
  if (!adminTest && form.get("startNow") !== "on") return { error: "consentRequired" };

  const [{ locale, currency }, t] = await Promise.all([getPreferences(), getMessages()]);
  let url: string;
  try {
    await db.user.updateMany({ where: { id: user.id }, data: { locale } });
    url = await startCheckout({
      user,
      server,
      plan: server.plan,
      days: 0,
      currency,
      locale,
      productName: format(t.paidAddons.free.productName, { days: DOMAIN_DAYS, server: server.name }),
      startConsent: true,
      domain: { days: DOMAIN_DAYS, amount: ADDON_SPECS.domain.price[currency] },
      adminTest,
      method: payMethod(form),
    });
  } catch (err) {
    console.error("own domain checkout failed", server.id, err);
    return { error: "paymentsUnavailable" };
  }
  redirect(url);
}

/**
 * The AI assistant for any Minecraft server (src/lib/assistant.ts): the form's `buy` is
 * a level (STANDARD, PRO, MAX: ASSISTANT_DAYS with its budget) or a top-up of the budget
 * (`topup:<id>`), which needs paid days.
 */
export async function buyAssistantAction(id: string, _: CheckoutState, form: FormData): Promise<CheckoutState> {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server) redirect("/dashboard");
  if (!aiEnabled() || !isMinecraft(server.edition)) redirect(`/dashboard/servers/${server.id}`);
  const adminTest = await adminTestBuy(form, server, user.id);
  if (!adminTest && form.get("startNow") !== "on") return { error: "consentRequired" };

  const [{ locale, currency }, t] = await Promise.all([getPreferences(), getMessages()]);
  const buy = String(form.get("buy") ?? "");
  const topup = assistantPaid(server) ? ASSISTANT_TOPUPS.find((p) => buy === `topup:${p.id}`) : undefined;
  const level = levelsToBuy(server).find((l) => l.id === buy)?.id;
  // Not on offer any more, e.g. the days ran out while the page was open: it shows what is.
  if (!topup && !level) redirect(`/dashboard/servers/${server.id}/asystent`);
  let url: string;
  try {
    await db.user.updateMany({ where: { id: user.id }, data: { locale } });
    url = await startCheckout({
      user,
      server,
      plan: server.plan,
      days: 0,
      currency,
      locale,
      productName: level
        ? format(t.assistant.productName, { level: t.assistant.levels[level].name, days: ASSISTANT_DAYS, server: server.name })
        : format(t.assistant.topupProduct, { server: server.name }),
      startConsent: true,
      ai: level ? assistantOrder(level, currency) : { days: 0, amount: topup!.price[currency], creditUsd: topup!.creditUsd },
      adminTest,
      method: payMethod(form),
    });
  } catch (err) {
    console.error("assistant checkout failed", server.id, err);
    return { error: "paymentsUnavailable" };
  }
  redirect(url);
}

/** Drops an add-on now (what's paid isn't given back); the next payment no longer includes it. */
export async function removeAddonAction(id: string, addon: AddonId) {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server || !server.addons.includes(addon)) return;
  await db.server.update({
    where: { id: server.id },
    data: {
      addons: server.addons.filter((a) => a !== addon),
      // Days bought on the free plan still carry it.
      ...(addon === "domain" && !domainPaidFor(server) && !hasMainAddress(server) && { customDomain: null }),
      // The container keeps the backups count it was made with until it's rebuilt, on its next start.
      ...(addon === "backups" && server.status === "RUNNING" && { pluginsPending: true }),
    },
  });
  // Console joining dropped: the broadcaster goes, with its sign-in.
  if (addon === "xbox") {
    await db.server.update({ where: { id: server.id }, data: { xbox: false } });
    await agent.disableXbox(server.id).catch((err) => console.error("xbox not stopped", server.id, err));
  }
  if (addon === "domain") await syncHostAliases().catch((err) => console.error("host aliases not sent", err));
  if (addon === "disk") await syncDiskLimits().catch((err) => console.error("disk limits not sent", err));
  revalidatePath(`/dashboard/servers/${id}/addons`);
}

/** Turns automatic renewal on (with the card already saved for this server) or off. */
export async function setAutoRenewAction(id: string, on: boolean) {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server) return;
  // On needs a card; a server without one gets it by paying once with the box ticked.
  if (on && !server.renewCard) return;
  await db.server.update({ where: { id: server.id }, data: { autoRenew: on } });
  revalidatePath(`/dashboard/servers/${id}/billing`);
}

/** The server, if the signed-in user may do what's needed with it (see src/lib/access.ts). */
async function serverOrThrow(id: string, need: ServerNeed) {
  const access = await getServerAccess(id, (await requireUser()).id);
  if (!access || !allows(access, need)) throw new Error("Server not found");
  // A change to it is under way (src/lib/serverJob.ts): its window covers the panel, this holds a click from another tab.
  if (jobBlocks(id)) throw new Error("The server is being changed");
  // While an admin works on it (src/lib/adminWork.ts) the owner waits; the window says so, this holds a click that got past it.
  if (access.role !== "admin" && adminWorking(access.server)) throw new Error("An admin is working on this server");
  return access.server;
}

export async function startServerAction(id: string): Promise<{ error?: ServerErrorCode; queued?: boolean }> {
  return startAndLog(id, "start");
}

/** The start link's button (src/lib/startLink.ts): no account needed, the token is the permission. */
export async function startByLinkAction(token: string): Promise<{ error?: "closed" | "tooMany" | "failed" }> {
  const server = typeof token === "string" ? await serverByStartToken(token) : null;
  if (!server || !canStartByLink(server)) return { error: "closed" };
  // Per server, not per address: the Discord bot (src/lib/discord.ts) starts everyone's from Discord's own.
  const key = `startlink:${server.id}`;
  if (isLimited(key, 12, 60 * 60_000)) return { error: "tooMany" };
  // Already up or on its way: a second friend's click changes nothing.
  if (["online", "starting", "restarting"].includes(await getLiveState(server))) return {};
  hit(key);
  const { error } = await runStart(server, "linkStart");
  return error ? { error: "failed" } : {};
}

async function startAndLog(id: string, kind: "start" | "restart") {
  return runStart(await serverOrThrow(id, "view"), kind);
}

/** Starts the server and puts how it went on its history. */
async function runStart(server: Server, kind: "start" | "restart" | "linkStart"): Promise<{ error?: ServerErrorCode; queued?: boolean }> {
  const { id } = server;
  await noteUse(id); // whatever comes of the start
  try {
    const result = await startServer(server);
    // Once, when it joins the line: the panel asks again every minute while its owner waits.
    if (result.queued) {
      if (!server.queuedAt) await logServerEvent(server, "queued");
    }
    else if (result.error) await logServerEvent(server, "startFailed", result.error);
    else {
      // Read again: a full machine makes a free server start on another one.
      const now = await db.server.findUnique({ where: { id }, select: { node: true } });
      await logServerEvent(server, kind, now?.node ?? server.node);
    }
    return result;
  } catch (err) {
    await logServerEvent(server, "startFailed", err instanceof Error ? err.message.slice(0, 120) : "");
    if (!(err instanceof agent.AgentError)) throw err;
    console.error("start failed", id, err);
    // A restart has already stopped it, so say it's off now.
    return { error: agent.isUnreachable(err) ? "machineDown" : kind === "restart" ? "restartFailed" : "agentUnavailable" };
  }
}

async function startServer(server: Server): Promise<{ error?: ServerErrorCode; queued?: boolean }> {
  const { id } = server;
  // Unpaid servers stay off until someone pays.
  if (server.status === "SUSPENDED" || server.status === "AWAITING_PAYMENT") return {};
  if (server.deleteAt) return { error: "beingDeleted" };
  if (server.testCopyUnfinished) return { error: "copyUnfinished" };
  // Being copied to another machine: started now, it would play on in the copy that goes away.
  if (beingMoved(server)) return server.plan === "FREE" ? { queued: true } : { error: "agentUnavailable" };
  // A plugin or mod taken off Modrinth, or needing one that was, would keep the server
  // down ("404 Not Found" in the console): it leaves the list and the server is rebuilt without it.
  const type = addonType(server);
  if (type === "plugin" || type === "mod") {
    const loader = type === "plugin" ? "paper" : server.kind;
    const gone = await uninstallableProjects(server.plugins.filter(isProjectId), loader, server.version === "LATEST" ? undefined : server.version);
    if (gone.length) {
      server.plugins = server.plugins.filter((p) => !gone.includes(p));
      server.pluginsPending = true;
      await db.server.update({ where: { id: server.id }, data: { plugins: server.plugins, pluginsPending: true } });
      console.log("dropped plugins Modrinth can no longer install", server.id, gone);
    }
  }
  try {
    // Plugins changed while it ran: rebuild it with the new list on the way up.
    // Hytale: a new container brings a new game session (src/lib/hytale.ts).
    // A container of another type (its rebuild failed after a type change) is made again too.
    if (server.pluginsPending || server.edition === "HYTALE" || (await wrongContainer(server))) await buildAndStart(server);
    else
      await agent.startServer(server.id).catch(async (err) => {
        // Nothing on its machine (e.g. moved there before its container was built): build it now.
        if (!(err instanceof agent.AgentError && err.status === 404)) throw err;
        await buildAndStart(server);
      });
  } catch (err) {
    // Its port is taken on its machine: rebuilt with its own port (or the next free one) and started.
    if (agent.portInUse(err) && (await startOnFreePort(server).catch((e) => (console.error("start on a free port failed", server.id, e), null)))) {
      await db.server.update({ where: { id: server.id }, data: { status: "RUNNING", pluginsPending: false, queuedAt: null } });
      revalidatePath(`/dashboard/servers/${id}`, "layout");
      return {};
    }
    // A free server's machine is full right now: it moves to one with room and starts there.
    if (agent.isFull(err) && server.plan === "FREE" && (await startElsewhere(server).catch(() => null))) {
      await db.server.update({ where: { id: server.id }, data: { status: "RUNNING", pluginsPending: false, queuedAt: null } });
      revalidatePath(`/dashboard/servers/${id}`, "layout");
      return {};
    }
    if (agent.isFull(err)) {
      // A free server waits in line and starts by itself once there is room (startQueue.ts).
      if (server.plan === "FREE") {
        if (server.queuedAt) return { queued: true };
        await db.server.update({ where: { id: server.id }, data: { queuedAt: new Date() } });
        await logRefusal("startFull", { plan: server.plan, userId: server.ownerId, serverId: server.id, node: server.node });
        revalidatePath(`/dashboard/servers/${id}`, "layout");
        return { queued: true };
      }
      await logRefusal("startFull", { plan: server.plan, userId: server.ownerId, serverId: server.id, node: server.node });
      return { error: "fullPaid" };
    }
    if (agent.isDiskFull(err)) {
      revalidatePath(`/dashboard/servers/${id}`, "layout");
      return { error: "diskFull" };
    }
    await logRefusal("startFailed", { plan: server.plan, userId: server.ownerId, serverId: server.id, node: server.node });
    throw err;
  }
  await db.server.update({ where: { id: server.id }, data: { status: "RUNNING", pluginsPending: false, queuedAt: null } });
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return {};
}

/**
 * The owner agreed, in the window after a start that stopped on a mod with only
 * alpha builds, that such mods may install on this server (at their own risk):
 * it is rebuilt with alphas allowed and started.
 */
export async function enableAlphaModsAction(id: string): Promise<{ error?: ServerErrorCode; queued?: boolean }> {
  const server = await serverOrThrow(id, "settings");
  if (!isModLoader(server.kind)) return {};
  await db.server.update({ where: { id: server.id }, data: { alphaMods: true, pluginsPending: true } });
  if (!server.alphaMods) await logServerEvent(server, "settings", "mody alpha wł.");
  return startAndLog(id, "start");
}

/** "Kotlin for Forge", "kotlinforforge" and "kotlin-for-forge" all compare as "kotlinforforge". */
const modKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The owner chose, in the window after a start that stopped because a mod needs a library the
 * server can't get, to remove that mod and start. `names` are the mods as the log names them (a
 * Modrinth title or a mod ID); the server's Modrinth mods are matched by title or slug.
 */
export async function removeModsAndStartAction(id: string, names: string[]): Promise<{ error?: ServerErrorCode | "notFound"; queued?: boolean }> {
  const server = await serverOrThrow(id, "plugins");
  const keys = new Set(names.slice(0, 10).map(modKey));
  const infos = await getPluginInfos(server.plugins.filter(isProjectId));
  const gone = server.plugins.filter((p) => {
    const i = infos.get(p);
    return i && (keys.has(modKey(i.title)) || keys.has(modKey(i.slug)));
  });
  if (gone.length === 0) return { error: "notFound" };
  const pluginVersions = parsePins(server.pluginVersions)
    .filter((p) => !gone.includes(p.project))
    .map(pinEntry);
  await db.server.update({ where: { id: server.id }, data: { plugins: server.plugins.filter((p) => !gone.includes(p)), pluginVersions, pluginsPending: true } });
  await logServerEvent(server, "settings", `usunięte mody bez biblioteki: ${gone.map((p) => infos.get(p)?.title ?? p).join(", ").slice(0, 80)}`);
  return startAndLog(id, "start");
}

/**
 * "Zainstaluj Forge od nowa" in Settings: for a Forge or NeoForge server whose
 * loader lost files (it stops before loading a world). Stops it, has the agent
 * drop the loader's install, and starts it, so the image installs it anew.
 */
export async function reinstallLoaderAction(id: string): Promise<{ error?: ServerErrorCode; queued?: boolean }> {
  const server = await serverOrThrow(id, "settings");
  if (!forgeLoader(server)) return {};
  if (server.status === "SUSPENDED" || server.status === "AWAITING_PAYMENT") return {};
  await agent.stopServer(server.id).catch(() => {}); // already off is fine
  await agent.reinstallLoader(server.id);
  await logServerEvent(server, "settings", `${forgeLoader(server) === "neoforge" ? "NeoForge" : "Forge"} od nowa`);
  return startAndLog(id, "start");
}

/**
 * Puts the server on another build of its mod loader ("" for the automatic one),
 * keeping its Minecraft version, world and mods. A running server restarts with
 * it; paid plans get a backup first unless the owner skips it. The work goes on
 * after the answer (src/lib/serverJob.ts).
 */
export async function saveLoaderVersionAction(
  id: string,
  build: string,
  backup: boolean,
): Promise<{ error?: keyof Messages["settings"]["loaderVersion"]["errors"]; started?: boolean }> {
  const server = await serverOrThrow(id, "settings");
  const loader = pickableLoader(server);
  if (!loader || typeof build !== "string") return { error: "failed" };
  const before = pinnedLoader(server) ?? "";
  // The same build again rebuilds the server with it, for one that didn't take it the first time.
  if (build && build !== before && !(await loaderBuilds(server)).includes(build)) return { error: "notOffered" };
  await startJob(server.id, "loader", { backup: onHost(server) && wantsBackup(server, backup), steps: ["rebuild"] }, async () => {
    const updated = await db.server.update({ where: { id: server.id }, data: { loaderVersion: build ? loaderPin(server, build) : null } });
    const name = (b: string) => b || "automatycznie";
    await logServerEvent(server, "settings", `${LOADER_NAMES[loader]}: ${build === before ? `${name(build)} jeszcze raz` : change(name(before), name(build))}`);
    const made = await applyToHost(updated);
    if (made && build && made.loaderVersion !== build) {
      console.error("the machine's agent is too old for a loader version, run update-nodes.sh", server.id, server.node);
      throw new JobFailed("oldMachine");
    }
    revalidatePath(`/dashboard/servers/${id}`, "layout");
    return `/dashboard/servers/${id}/settings?loader=saved`;
  });
  return { started: true };
}

/** Gives up a free server's place in the line for room to start. */
export async function leaveQueueAction(id: string) {
  const server = await serverOrThrow(id, "view");
  await db.server.update({ where: { id: server.id }, data: { queuedAt: null } });
  revalidatePath(`/dashboard/servers/${id}`, "layout");
}

/** Stops it on its machine; the error to show when that didn't work. */
async function stopOnHost(id: string): Promise<ServerErrorCode | undefined> {
  try {
    await agent.stopServer(id);
  } catch (err) {
    if (!(err instanceof agent.AgentError)) throw err;
    if (err.status === 404) return; // not built there: off already
    console.error("stop failed", id, err);
    return agent.isUnreachable(err) ? "machineDown" : "stopFailed";
  }
}

export async function stopServerAction(id: string): Promise<{ error?: ServerErrorCode }> {
  const server = await serverOrThrow(id, "view");
  // Unpaid, so it's off already.
  if (server.status === "SUSPENDED" || server.status === "AWAITING_PAYMENT") return {};
  const error = await stopOnHost(server.id);
  if (error) return { error };
  // Not if it was suspended meanwhile: "stopped" could be started again without paying.
  await db.server.updateMany({ where: { id: server.id, status: { notIn: ["SUSPENDED", "AWAITING_PAYMENT"] } }, data: { status: "STOPPED", queuedAt: null } });
  await logServerEvent(server, "stop");
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return {};
}

/** Stops the server and starts it again, e.g. after adding a plugin or when it lags. */
export async function restartServerAction(id: string): Promise<{ error?: ServerErrorCode }> {
  const server = await serverOrThrow(id, "view");
  if (server.status === "SUSPENDED" || server.status === "AWAITING_PAYMENT") return {};
  if (server.deleteAt) return { error: "beingDeleted" };
  const error = await stopOnHost(server.id);
  if (error) return { error };
  return startAndLog(id, "restart");
}

/**
 * Deletes the server once its owner typed its name. A paid one is only stopped
 * and stays for DELETE_UNDO_DAYS, so a wrong click can be taken back; the
 * billing job then removes it (`gone` says it went at once).
 */
export async function deleteServerAction(id: string, typedName: string): Promise<{ error?: "failed"; gone?: boolean }> {
  const server = await serverOrThrow(id, "owner");
  if (typeof typedName !== "string" || typedName.trim().toLowerCase() !== server.name.trim().toLowerCase()) return { error: "failed" };
  try {
    if (!deletesLater(server)) await destroyServer(server);
    else if (!server.deleteAt) {
      await agent.stopServer(server.id).catch((err) => {
        // Not built on its machine: nothing to stop.
        if (!(err instanceof agent.AgentError && err.status === 404)) throw err;
      });
      await db.server.update({ where: { id: server.id }, data: { deleteAt: new Date(Date.now() + DELETE_UNDO_DAYS * 24 * 60 * 60_000), queuedAt: null } });
      await db.server.updateMany({ where: { id: server.id, status: { notIn: ["SUSPENDED", "AWAITING_PAYMENT"] } }, data: { status: "STOPPED" } });
      await logServerEvent(server, "deleteAsked");
    }
  } catch (err) {
    console.error("deleting server failed", server.id, err);
    return { error: "failed" };
  }
  return { gone: !deletesLater(server) };
}

/** Takes a deletion back while the server is still there; it stays off until started. */
export async function undoDeleteAction(id: string): Promise<{ error?: "failed" }> {
  const server = await serverOrThrow(id, "owner");
  const { count } = await db.server.updateMany({ where: { id: server.id, deleteAt: { not: null } }, data: { deleteAt: null } });
  if (count) await logServerEvent(server, "deleteUndone");
  return {};
}

/** "Usuń od razu" on a server already waiting to be deleted, e.g. to free its address. */
export async function deleteNowAction(id: string): Promise<{ error?: "failed" }> {
  const server = await serverOrThrow(id, "owner");
  if (!server.deleteAt) return { error: "failed" };
  try {
    await destroyServer(server);
  } catch (err) {
    console.error("deleting server failed", server.id, err);
    return { error: "failed" };
  }
  return {};
}

export type BackupResult = { error?: ServerErrorCode };

const BACKUP_NAME = /^\d{8}-\d{6}\.tar\.gz$/;
const BACKUP_COOLDOWN_MS = 15 * 60_000;

/** Whether the panel may make or restore backups (a paid plan that's paid up). */
function backupsAllowed(server: { plan: Plan; status: ServerStatus }) {
  return planById(server.plan).backupsKept > 0 && server.status !== "SUSPENDED" && server.status !== "AWAITING_PAYMENT";
}

/** Backs up the world now. One every few minutes is plenty, so closer ones are refused. */
export async function createBackupAction(id: string): Promise<BackupResult> {
  const server = await serverOrThrow(id, "backups");
  if (!backupsAllowed(server)) return { error: "backupFailed" };
  try {
    const { backups } = await agent.listBackups(server.id);
    if (backups[0] && Date.now() - Date.parse(backups[0].createdAt) < BACKUP_COOLDOWN_MS) return { error: "tooSoon" };
    await agent.createBackup(server.id);
  } catch (err) {
    console.error("backup failed", server.id, err);
    return { error: "backupFailed" };
  }
  await logServerEvent(server, "backup");
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return {};
}

/** The same from the panel's button: the backup goes on after the answer, with the panel free to use meanwhile. */
export async function startBackupAction(id: string): Promise<BackupResult> {
  const server = await serverOrThrow(id, "backups");
  if (!backupsAllowed(server)) return { error: "backupFailed" };
  const last = (await agent.listBackups(server.id).catch(() => null))?.backups[0];
  if (last && Date.now() - Date.parse(last.createdAt) < BACKUP_COOLDOWN_MS) return { error: "tooSoon" };
  await startJob(server.id, "backup", { steps: ["backup"], background: true }, async () => {
    await agent.createBackup(server.id).catch((err) => {
      console.error("backup failed", server.id, err);
      throw new JobFailed("backupOnly");
    });
    await logServerEvent(server, "backup");
    revalidatePath(`/dashboard/servers/${id}`, "layout");
  });
  return {};
}

/** Puts a backup back over the server's files; the work goes on after the answer (src/lib/serverJob.ts). */
export async function restoreBackupAction(id: string, name: string, copyFirst = false): Promise<BackupResult> {
  const server = await serverOrThrow(id, "backups");
  if (!backupsAllowed(server) || !BACKUP_NAME.test(name)) return { error: "restoreFailed" };
  if (copyFirst) {
    // The copy of how things are now mustn't push out the backup being restored.
    const [list, state] = await Promise.all([agent.listBackups(server.id).catch(() => null), agent.getServerState(server.id).catch(() => null)]);
    if (!list) return { error: "restoreFailed" };
    if (!survivesNewBackup(list.backups, name, backupsFor(server), diskGbFor(server), nextBackupBytes(list.backups, state?.diskMb))) return { error: "noRoomForCopy" };
  }
  await startJob(server.id, "restore", { backup: copyFirst === true, steps: ["restore"] }, async () => {
    await (isTestCopy(server) ? restoreTestCopy(server, name) : agent.restoreBackup(server.id, name)).catch((err) => {
      console.error("restore failed", server.id, name, err);
      throw new JobFailed("restore");
    });
    await logServerEvent(server, "restore", name);
    revalidatePath(`/dashboard/servers/${id}`, "layout");
  });
  return {};
}

/** "Zachowaj": new backups don't push this one out; one per server, so protecting another frees the last. */
export async function keepBackupAction(id: string, name: string, on: boolean): Promise<BackupResult> {
  const server = await serverOrThrow(id, "backups");
  if (!backupsAllowed(server) || !BACKUP_NAME.test(name) || backupsFor(server) < 2) return { error: "backupKeepFailed" };
  try {
    await agent.keepBackup(server.id, name, on === true);
  } catch (err) {
    console.error("protecting a backup failed", server.id, name, err);
    return { error: "backupKeepFailed" };
  }
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return {};
}

/**
 * Deletes backups the owner picked, e.g. old copies of a world that has grown a lot.
 * A missing one counts as deleted; the newest stays only if the owner keeps it.
 */
export async function deleteBackupsAction(id: string, names: string[]): Promise<BackupResult> {
  const server = await serverOrThrow(id, "backups");
  if (server.status === "AWAITING_PAYMENT" || names.length === 0 || names.length > 100 || !names.every((n) => BACKUP_NAME.test(n))) {
    return { error: "backupDeleteFailed" };
  }
  const deleted: string[] = [];
  try {
    for (const name of names) {
      try {
        await agent.deleteBackup(server.id, name);
      } catch (err) {
        if (!(err instanceof agent.AgentError && err.status === 404)) throw err;
      }
      deleted.push(name);
    }
  } catch (err) {
    console.error("backup delete failed", server.id, err);
    if (deleted.length) await logServerEvent(server, "backupDelete", deleted.join(", "));
    revalidatePath(`/dashboard/servers/${id}`, "layout");
    return { error: err instanceof agent.AgentError && err.status === 409 ? "backupBusy" : "backupDeleteFailed" };
  }
  await logServerEvent(server, "backupDelete", deleted.join(", "));
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return {};
}

export type SettingsState = { started?: boolean; error?: keyof Messages["settings"]["errors"]; player?: string };

const settingsSchema = z.object({
  version: z.string().optional(),
  gameMode: z.enum(GAME_MODES),
  difficulty: z.enum(DIFFICULTIES),
  motd: z.string().trim(),
  pvp: z.literal("on").optional(),
  maxPlayers: z.coerce.number().int().optional(),
  allowFlight: z.literal("on").optional(),
  hardcore: z.literal("on").optional(),
  commandBlocks: z.literal("on").optional(),
  allowNether: z.literal("on").optional(),
  allowEnd: z.literal("on").optional(),
  forceGamemode: z.literal("on").optional(),
  spawnMonsters: z.literal("on").optional(),
  spawnProtection: z.coerce.number().int().min(0).max(SPAWN_PROTECTION_MAX).optional(),
  viewDistance: z.coerce.number().int().optional(),
  whitelist: z.literal("on").optional(),
  players: z.string().default(""),
  nonPremium: z.literal("on").optional(),
  crossplay: z.literal("on").optional(),
  hubLink: z.literal("on").optional(),
  alphaMods: z.literal("on").optional(),
  backup: z.string().optional(), // "off" to skip the backup before another version
  now: z.literal("on").optional(), // the AI assistant waits for the end instead of watching the window
});

/**
 * Saves the game settings and rebuilds the server with them (a running one
 * restarts). What can be refused is checked here; the work goes on after the
 * answer (src/lib/serverJob.ts), with a backup before another version.
 */
export async function saveSettingsAction(id: string, _: SettingsState, form: FormData): Promise<SettingsState> {
  const server = await serverOrThrow(id, "settings");
  const parsed = settingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success || !isMinecraft(server.edition)) return { error: "invalidSettings" };
  const s = parsed.data;
  const java = server.edition === "JAVA";

  // Bedrock always runs the newest version, game modes follow their plugins and mod packs
  // their pack; plain Java and mod loaders keep their version unless a listed one is picked.
  const offered = java ? await offeredVersions(server.kind) : [];
  const version = s.version && (offered.includes(s.version) || s.version === server.version) ? s.version : server.version;
  if (motdVisible(s.motd).length > MOTD_MAX || s.motd.length > MOTD_RAW_MAX || /[\p{Cc}]/u.test(s.motd)) return { error: "motdTooLong" };
  const limit = serverPlayerLimit(server, planById(server.plan));
  if (s.maxPlayers !== undefined && (s.maxPlayers < 1 || s.maxPlayers > limit)) return { error: "maxPlayersRange" };
  if (s.viewDistance !== undefined && (s.viewDistance < VIEW_DISTANCE_MIN || s.viewDistance > viewDistanceMax(server.plan))) return { error: "viewDistanceRange" };
  const players = parsePlayers(s.players);
  const bad = players.find((p) => !isValidPlayerName(server.edition, p));
  if (bad) return { error: "invalidPlayer", player: bad };
  if (players.length > WHITELIST_MAX) return { error: "tooManyPlayers" };
  const whitelist = s.whitelist === "on";
  if (whitelist && players.length === 0) return { error: "whitelistEmpty" };
  // Names without a Minecraft account are fine too: the agent lists them by
  // their offline ID (agent/whitelist.go), so the server still starts.
  const nonPremium = canRunNonPremium({ ...server, version }) && s.nonPremium === "on";
  // Checked on the version saved now; kept as it was where there's no checkbox (mods).
  const hubLink = canHubLink({ ...server, version }) ? s.hubLink === "on" : server.hubLink;
  const newVersion = version !== server.version;

  const failed = await startJob(
    server.id,
    newVersion ? "version" : "settings",
    { backup: newVersion && onHost(server) && wantsBackup(server, s.backup), steps: newVersion ? ["files", "rebuild"] : ["rebuild"], now: s.now === "on" },
    async (next) => {
      // An older version can't open a world a newer one saved (the server would keep stopping),
      // so the server gets a fresh world for it. The old one stays under Worlds, and
      // "Cofnij zmianę" puts both the version and the world back.
      let newWorld: string | null = null;
      // On Fabric, Forge and NeoForge the mods change with the version (other builds, some dropped),
      // and a world their old builds made rarely survives that, so it starts fresh too.
      if (onHost(server) && version !== server.version && (isModLoader(server.kind) || (await worldTooNew(server, activeLevel(server), version)))) {
        const { entries } = await agent.listFiles(server.id, ".").catch(() => ({ entries: [] as { name: string }[] }));
        newWorld = nextWorldName([...entries.map((e) => e.name), activeLevel(server)]);
      }
      // Plugins and mods with nothing for the new version leave the list, and jars the panel
      // downloaded (CurseForge, Hangar, SpigotMC) are picked again for it (src/lib/addonVersions.ts).
      let plugins = server.plugins;
      let dropped: string[] = [];
      if (version !== server.version) {
        const fitted = await fitAddonsToVersion(server, version);
        if (!fitted) throw new JobFailed("curseforge");
        ({ plugins, dropped } = fitted);
      }

      const updated = await db.server.update({
        where: { id: server.id },
        data: {
          version,
          plugins,
          gameMode: s.gameMode,
          difficulty: s.difficulty,
          motd: s.motd,
          pvp: java ? s.pvp === "on" : server.pvp,
          // The plan's limit is kept as no pick, so a bigger plan raises it.
          maxPlayers: s.maxPlayers === undefined || s.maxPlayers === limit ? null : s.maxPlayers,
          allowFlight: java ? s.allowFlight === "on" : server.allowFlight,
          hardcore: java ? s.hardcore === "on" : server.hardcore,
          commandBlocks: java ? s.commandBlocks === "on" : server.commandBlocks,
          allowNether: java ? s.allowNether === "on" : server.allowNether,
          allowEnd: java ? s.allowEnd === "on" : server.allowEnd,
          forceGamemode: java ? s.forceGamemode === "on" : server.forceGamemode,
          spawnMonsters: java ? s.spawnMonsters === "on" : server.spawnMonsters,
          spawnProtection: java ? (s.spawnProtection ?? server.spawnProtection) : server.spawnProtection,
          // The plan's default is kept as no pick, so changing plans moves it.
          viewDistance: !java || s.viewDistance === undefined ? server.viewDistance : s.viewDistance === viewDistanceDefault(server.plan) ? null : s.viewDistance,
          whitelist,
          whitelistPlayers: players,
          // On the version saved now: a mod server's login mod runs only on some.
          onlineMode: !nonPremium,
          // We add no login plugin: owners add one in Plugins if they want. A server that already
          // runs non-premium with our AuthMe keeps it (its players have passwords there).
          // A version our login mod doesn't run on leaves it to the owner too.
          ownLogin: server.onlineMode || !ourLoginRuns({ ...server, version }) ? true : server.ownLogin,
          // Kept as it was where there's no checkbox for it.
          crossplay: canCrossplay(server) ? s.crossplay === "on" : server.crossplay,
          hubLink,
          // Only mod loaders have the checkbox.
          alphaMods: isModLoader(server.kind) ? s.alphaMods === "on" : server.alphaMods,
          // Made once and kept: players' return tickets stay valid while the link is on.
          ...(hubLink && !server.hubLinkPrivateKey && hubLinkKeys()),
          // A new version can be taken back with "Cofnij zmianę" (src/lib/undoChange.ts).
          ...(version !== server.version && { undoChange: undoSnapshot(server, "version", activeLevel(server)) }),
          // Made on the next start, by the version picked now.
          ...(newWorld && { level: newWorld, levelSeed: randomSeed(), levelType: "normal" }),
        },
      });

      if (version !== server.version) {
        const notes = [newWorld && `nowy świat ${newWorld}`, dropped.length && `bez: ${dropped.join(", ")}`].filter(Boolean);
        await logServerEvent(server, "version", change(server.version, version) + (notes.length ? ` (${notes.join("; ")})` : ""));
      }
      const changed = SETTING_FIELDS.filter((k) => JSON.stringify(server[k]) !== JSON.stringify(updated[k]));
      if (changed.length) await logServerEvent(server, "settings", changed.map((k) => settingText(k, updated[k])).join(", "));
      next("rebuild");
      await applyToHost(updated);
      revalidatePath(`/dashboard/servers/${id}`, "layout");
      const params = new URLSearchParams({
        settings: "saved",
        ...(newWorld && { newWorld }),
        ...(dropped.length && { dropped: dropped.join(", ").slice(0, 300) }),
      });
      return `/dashboard/servers/${id}?${params}`;
    },
  );
  return failed ? { error: "applyFailed" } : { started: true };
}

const quickChange = z.union([
  z.strictObject({ gameMode: z.enum(GAME_MODES) }),
  z.strictObject({ difficulty: z.enum(DIFFICULTIES) }),
  z.strictObject({ maxPlayers: z.number().int() }),
  z.strictObject({ pvp: z.boolean() }),
  z.strictObject({ nonPremium: z.boolean() }),
]);
export type QuickChange = z.infer<typeof quickChange>;

/**
 * One setting changed right where the panel shows it, the rest as it is. A
 * server that is off is ready when this answers; a running one restarts with
 * it after the answer, in the window every longer change has.
 */
export async function quickSettingAction(id: string, change: QuickChange, off: boolean): Promise<SettingsState> {
  const parsed = quickChange.safeParse(change);
  if (!parsed.success) return { error: "invalidSettings" };
  const form = settingsForm(await serverOrThrow(id, "settings"), parsed.data);
  if ("nonPremium" in parsed.data) {
    if (parsed.data.nonPremium) form.set("nonPremium", "on");
    else form.delete("nonPremium");
  }
  if (off === true) form.set("now", "on");
  return saveSettingsAction(id, {}, form);
}

/** Another Minecraft version, picked from the list at the top of the panel; the same as picking it in Settings. */
export async function changeVersionAction(id: string, version: string, backup: boolean): Promise<SettingsState> {
  const server = await serverOrThrow(id, "settings");
  if (server.edition !== "JAVA" || !(await offeredVersions(server.kind)).includes(version)) return { error: "invalidSettings" };
  const form = settingsForm(server, {});
  form.set("version", version);
  form.set("backup", backup === false ? "off" : "on");
  return saveSettingsAction(id, {}, form);
}

// Settings worth a line on the server's history when they change (src/lib/serverEvents.ts).
const SETTING_FIELDS = [
  "gameMode",
  "difficulty",
  "motd",
  "pvp",
  "maxPlayers",
  "allowFlight",
  "hardcore",
  "commandBlocks",
  "allowNether",
  "allowEnd",
  "forceGamemode",
  "spawnMonsters",
  "spawnProtection",
  "viewDistance",
  "whitelist",
  "whitelistPlayers",
  "onlineMode",
  "crossplay",
  "hubLink",
  "alphaMods",
] as const;

// Polish names, since the history is read by the admin (Fiq writes Polish).
const SETTING_NAMES: Record<(typeof SETTING_FIELDS)[number], string> = {
  gameMode: "tryb gry",
  difficulty: "trudność",
  motd: "opis",
  pvp: "PvP",
  maxPlayers: "max graczy",
  allowFlight: "latanie",
  hardcore: "hardcore",
  commandBlocks: "bloki poleceń",
  allowNether: "Nether",
  allowEnd: "End",
  forceGamemode: "wymuszony tryb",
  spawnMonsters: "potwory",
  spawnProtection: "ochrona spawnu",
  viewDistance: "zasięg widzenia",
  whitelist: "whitelista",
  whitelistPlayers: "whitelista",
  onlineMode: "premium",
  crossplay: "crossplay",
  hubLink: "połączenie z hubem",
  alphaMods: "mody alpha",
};

function settingText(key: (typeof SETTING_FIELDS)[number], value: unknown) {
  if (key === "onlineMode") return value ? "premium" : "non-premium";
  if (key === "whitelistPlayers") return `whitelista: ${(value as string[]).length} graczy`;
  if (typeof value === "boolean") return `${SETTING_NAMES[key]} ${value ? "wł." : "wył."}`;
  return `${SETTING_NAMES[key]}: ${value === null ? "domyślnie" : String(value).slice(0, 40)}`;
}

export type NameState = { error?: "invalidName" | "invalidSubdomain" | "subdomainTaken" | "applyFailed" };

const renameSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[\p{L}\p{N} _-]{3,32}$/u),
  subdomain: z.string().trim().toLowerCase().optional(),
});

/**
 * Renames the server and, on Java, changes its address. The router finds a
 * Java container by its address label, so a new address rebuilds the container
 * (files and world stay) and the routes to the other machines and own domains
 * are sent again. The old address stops working at once.
 */
export async function renameServerAction(id: string, _: NameState, form: FormData): Promise<NameState> {
  const server = await serverOrThrow(id, "owner");
  const { error, same } = await rename(server, form);
  if (error) return { error };
  if (same) return {};
  redirect(`/dashboard/servers/${id}?settings=saved`);
}

/** The pencil beside the server's name at the top of the panel: only the name, and the page stays where it is. */
export async function renameInPlaceAction(id: string, name: string): Promise<NameState> {
  const server = await serverOrThrow(id, "owner");
  const form = new FormData();
  form.set("name", String(name));
  const { error } = await rename(server, form);
  return { error };
}

async function rename(server: Server, form: FormData): Promise<NameState & { same?: boolean }> {
  const parsed = renameSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "invalidName" };
  const { name } = parsed.data;
  const java = server.edition === "JAVA";
  const subdomain = java ? (parsed.data.subdomain ?? server.subdomain ?? "").replace(/-+$/, "") : server.subdomain;
  const moved = java && subdomain !== server.subdomain;
  if (moved && !isValidSubdomain(subdomain ?? "")) return { error: "invalidSubdomain" };
  if (name === server.name && !moved) return { same: true };
  let updated;
  try {
    updated = await db.server.update({ where: { id: server.id }, data: { name, subdomain } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { error: "subdomainTaken" };
    throw err;
  }
  await logServerEvent(server, "rename", [name !== server.name && change(server.name, name), moved && `adres ${change(server.subdomain, subdomain)}`].filter(Boolean).join(", "));
  if (moved) {
    try {
      if (onHost(updated)) await applyToHost(updated);
      if (updated.node !== MAIN_NODE) await syncPeerRoutes();
      if (updated.customDomain) await syncHostAliases();
    } catch (err) {
      console.error("address change not applied", server.id, err);
      return { error: "applyFailed" };
    }
  }
  revalidatePath(`/dashboard/servers/${server.id}`, "layout");
  return {};
}

export type IconState = { error?: "iconInvalid" | "applyFailed"; /** The saved picture's version, for its address. */ icon?: string };

/** Saves the picture in the server list (the browser already made it a 64×64 PNG). */
export async function saveIconAction(id: string, _: IconState, form: FormData): Promise<IconState> {
  const server = await serverOrThrow(id, "settings");
  const file = form.get("icon");
  if (server.edition !== "JAVA" || !(file instanceof Blob) || file.size > 64 * 1024) return { error: "iconInvalid" };
  const png = new Uint8Array(await file.arrayBuffer());
  if (!isServerIcon(png)) return { error: "iconInvalid" };
  if (!canChangeFiles(server)) return { error: "applyFailed" };
  try {
    await agent.writeFile(server.id, "server-icon.png", new Blob([png]).stream(), png.length);
  } catch (err) {
    console.error("save icon failed", server.id, err);
    return { error: "applyFailed" };
  }
  forgetServerIcon(server.id);
  return { icon: iconVersion(png) };
}

const terrariaSettingsSchema = z.object({ motd: z.string().trim(), password: z.string().default("") });

/** Saves a Terraria server's settings (its world is set when made) and rebuilds it with them. */
export async function saveTerrariaSettingsAction(id: string, _: SettingsState, form: FormData): Promise<SettingsState> {
  const server = await serverOrThrow(id, "settings");
  const parsed = terrariaSettingsSchema.safeParse(Object.fromEntries(form));
  if (server.edition !== "TERRARIA" || !parsed.success) return { error: "invalidSettings" };
  const { motd, password } = parsed.data;
  if (motd.length > MOTD_MAX || /[\p{Cc}]/u.test(motd)) return { error: "motdTooLong" };
  if (password && !SERVER_PASSWORD.test(password)) return { error: "invalidPassword" };

  const updated = await db.server.update({ where: { id: server.id }, data: { motd, serverPassword: password || null } });
  try {
    await applyToHost(updated);
  } catch (err) {
    console.error("apply settings failed", server.id, err);
    return { error: "applyFailed" };
  }
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  redirect(`/dashboard/servers/${id}?settings=saved`);
}

const valheimSettingsSchema = z.object({ password: z.string().default(""), preset: z.enum(VALHEIM_PRESETS) });

/** Saves a Valheim server's password and difficulty preset, and rebuilds it with them. */
export async function saveValheimSettingsAction(id: string, _: SettingsState, form: FormData): Promise<SettingsState> {
  const server = await serverOrThrow(id, "settings");
  const parsed = valheimSettingsSchema.safeParse(Object.fromEntries(form));
  if (server.edition !== "VALHEIM" || !parsed.success) return { error: "invalidSettings" };
  const { password, preset } = parsed.data;
  if (!valheimPasswordOk(password, server.name)) return { error: "invalidValheimPassword" };

  const updated = await db.server.update({ where: { id: server.id }, data: { difficulty: preset, serverPassword: password } });
  try {
    await applyToHost(updated);
  } catch (err) {
    console.error("apply settings failed", server.id, err);
    return { error: "applyFailed" };
  }
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  redirect(`/dashboard/servers/${id}?settings=saved`);
}

export type CommandResult = { output?: string; error?: ServerErrorCode };

export async function sendCommandAction(id: string, command: string): Promise<CommandResult> {
  const server = await serverOrThrow(id, "console");
  const trimmed = command.trim().replace(/^\//, "");
  if (!trimmed || trimmed.length > 500) return { error: "commandFailed" };
  try {
    return { output: await agent.sendCommand(server.id, trimmed) };
  } catch (err) {
    if (err instanceof agent.AgentError && err.status === 409) return { error: "notRunning" };
    console.error("command failed", server.id, err);
    return { error: "commandFailed" };
  }
}

/** Switches this user's server panel between the menu on the left and the classic one-page look. */
export async function setClassicPanelAction(on: boolean) {
  const session = await getSession();
  if (!session?.user?.id) return;
  await db.user.update({ where: { id: session.user.id }, data: { classicPanel: on === true } });
  revalidatePath("/dashboard/servers", "layout");
}

export type AdRewardResult = { error?: "limit" | "notFree" | "failed"; until?: string; left?: number };

/**
 * A rewarded ad was watched to the end: the free server gets more slots and RAM for a day
 * (adReward.ts), at most twice in any 24 hours. A running server restarts with them.
 */
export async function adRewardAction(id: string): Promise<AdRewardResult> {
  const user = await requireUser();
  const server = await getOwnedServer(id, user.id);
  if (!server || server.plan !== "FREE" || !onHost(server)) return { error: "notFree" };
  const now = new Date();
  const since = new Date(now.getTime() - AD_WINDOW_MS);
  const watched = await db.adWatch.count({ where: { serverId: server.id, createdAt: { gt: since } } });
  if (watched >= AD_WATCHES_PER_DAY) return { error: "limit" };
  const boost = adBoostAfterWatch(server, now);
  const [, updated] = await db.$transaction([
    db.adWatch.create({ data: { serverId: server.id, userId: user.id } }),
    db.server.update({ where: { id: server.id }, data: boost }),
  ]);
  console.info("ad reward", server.id, "level", boost.adBoost);
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  try {
    await applyToHost(updated);
  } catch (err) {
    // Saved anyway: it gets them on its next start.
    console.error("ad reward not applied now", server.id, err);
  }
  return { until: boost.adBoostUntil.toISOString(), left: AD_WATCHES_PER_DAY - watched - 1 };
}
