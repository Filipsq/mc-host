import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { crossplayAddress, getLiveDetailsOnce, joinAddress, onHost } from "@/lib/servers";
import { allows, getServerAccess, type ServerNeed } from "@/lib/access";
import { diskLimitMb, formatDiskUse, formatMb, hardDiskLimitMb } from "@/lib/disk";
import { deletionDate } from "@/lib/billing";
import { idleDays, idleDeletionDate } from "@/lib/idle";
import { starterWeekPrice } from "@/lib/planMail";
import { formatPrice, planById } from "@/lib/plans";
import { ADDON_SPECS, hasMainAddress, hasOwnDomain } from "@/lib/addons";
import { canUpgrade } from "@/lib/upgrade";
import { START_OFFER_DISCOUNT, startOfferEnds } from "@/lib/startOffer";
import { RENEW_CODE_DISCOUNT, activeRenewCode } from "@/lib/renewCode";
import { maxPlayersFor, serverPlayerLimit, type Difficulty, type GameMode } from "@/lib/settings";
import { motdVisible } from "@/lib/motd";
import { ISLAND_COMMAND, LOADER_NAMES, isModLoader, isServerKind, modpackPage } from "@/lib/modpacks";
import { LOGIN_MODS, canCrossplay, canRunNonPremium, loginLoader } from "@/lib/plugins";
import { usesClassicPanel } from "@/lib/panelView";
import { kindLabel, shownVersion } from "@/lib/serverType";
import { allLoaderVersions, latestVersionNumber, offeredVersions } from "@/lib/addonVersions";
import { Activity, ArrowUpCircle, ChevronRight, Gamepad2, Gift, Globe, Joystick, Laptop, Monitor, Smartphone, type LucideIcon } from "lucide-react";
import { activeLevel } from "@/lib/worlds";
import { isTerrariaKind, isWorldDifficulty, isWorldSize } from "@/lib/terraria";
import { isMinecraft, isOtherGame, isValheimPreset } from "@/lib/otherGames";
import AutoRefresh from "@/components/AutoRefresh";
import { takesBedrockPlayers } from "@/lib/xbox";
import ClassicOverview from "./ClassicOverview";
import QuickSettings from "./QuickSettings";
import Stats from "./Stats";
import StartSteps from "./StartSteps";
import ShareButton from "@/components/ShareButton";
import { joinHelp } from "@/lib/joinSteps";
import CopyButton from "@/components/CopyButton";
import TestPaymentNotice from "@/components/TestPaymentNotice";
import UndoNotice from "./undo/UndoNotice";
import DroppedDialog from "./DroppedDialog";
import ResetServer from "./ResetServer";
import AdReward from "./AdReward";
import { db } from "@/lib/db";
import { AD_MANAGER_REWARDED_UNIT } from "@/lib/ads";
import { AD_WATCHES_PER_DAY, AD_WINDOW_MS, adBonus, adBoostLevel } from "@/lib/adReward";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ reset?: string; payment?: string; settings?: string; type?: string; dropped?: string; prezent?: string; undo?: string; newWorld?: string }>;
};

export default async function ServerPage({ params, searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) redirect("/login");

  const [{ id }, { reset: resetDone, payment, settings, type: typeChanged, dropped, prezent, undo, newWorld }] = await Promise.all([params, searchParams]);
  const access = await getServerAccess(id, session.user.id);
  if (!access) notFound();
  const { server } = access;
  // Friends see what the owner let them use; the rest of the panel stays hidden.
  const can = (need: ServerNeed) => allows(access, need);

  const [all, { locale, currency }, { live, agent }, latest, classic] = await Promise.all([
    getMessages(),
    getPreferences(),
    getLiveDetailsOnce(server.id, server.status),
    server.edition === "JAVA" && server.version === "LATEST" ? latestVersionNumber(server.kind) : undefined,
    usesClassicPanel(session.user.id),
  ]);
  const version = shownVersion(server.version, all.settings.latest, latest);
  // "Resetuj serwer": the owner of a Java server that runs; the versions it can pick for Paper and each loader.
  const resetVersions =
    can("owner") && server.edition === "JAVA" && onHost(server)
      ? { vanilla: await offeredVersions("vanilla"), ...(await allLoaderVersions()) }
      : null;
  const t = all.server;
  const b = all.billing;
  const tt = all.terraria;
  const terraria = server.edition === "TERRARIA";
  const terrariaKind = terraria && isTerrariaKind(server.kind) ? server.kind : null;
  const { host, port } = joinAddress(server);
  const bedrock = crossplayAddress(server);
  const join = joinHelp({
    server,
    version: server.version === "LATEST" ? (latest ?? version) : server.version,
    address: { host, port },
    bedrock,
    t: all.joinHelp,
  });
  const kind = server.edition === "JAVA" && isServerKind(server.kind) ? server.kind : "vanilla";
  const islandCommand = ISLAND_COMMAND[kind];
  const unpaid = live === "awaitingPayment" || live === "suspended";
  // What the server's files take, as the agent last measured, against what the plan gives.
  const diskUsed = agent?.diskMb;
  const diskLimit = diskLimitMb(server);
  const diskVars =
    diskUsed === undefined
      ? null
      : { used: formatMb(diskUsed, locale), limit: formatMb(diskLimit, locale), hard: formatMb(hardDiskLimitMb(diskLimit), locale) };
  // The Settings card's one line.
  const og = all.otherGames;
  const settingsSummary = (
    server.edition === "VALHEIM"
      ? [isValheimPreset(server.difficulty) && og.valheim.presets[server.difficulty], og.valheim.passwordOn]
      : server.edition === "HYTALE"
        ? [og.hytale.summary]
        : terraria
      ? [
          terrariaKind && tt.kinds[terrariaKind],
          format(tt.world, {
            size: isWorldSize(server.levelType) ? tt.sizes[server.levelType] : "",
            difficulty: isWorldDifficulty(server.difficulty) ? tt.difficulties[server.difficulty] : "",
          }),
          server.serverPassword && tt.passwordOn,
        ]
      : [
          server.edition === "JAVA" &&
            (kind === "vanilla"
              ? version
              : kind === "modpack" || isModLoader(kind)
                ? `${t.kinds[kind]} · ${version}`
                : t.kinds[kind]),
          all.settings.modes[server.gameMode as GameMode],
          all.settings.difficulties[server.difficulty as Difficulty],
          server.whitelist && all.settings.whitelistOn,
          !server.onlineMode && canRunNonPremium(server) && all.settings.nonPremiumOn,
          server.crossplay && canCrossplay(server) && all.settings.crossplayOn,
        ]
  )
    .filter(Boolean)
    .join(" · ");
  // On Minecraft servers, those who may change the settings get them as tiles instead of the one line.
  const quick = isMinecraft(server.edition) && can("settings") && !unpaid;
  const plan = planById(server.plan);
  const loginMod = loginLoader(server);
  const loginHint = kind === "modpack" ? all.settings.loginHintPack : loginMod ? format(all.settings.loginHintMods, { mod: LOGIN_MODS[loginMod].title }) : all.settings.loginHintPlugins;
  const reset = resetVersions && (
    <ResetServer
      key={server.updatedAt.getTime()} // a fresh, closed window after a reset
      id={server.id}
      current={{ kind: server.kind, version: server.version }}
      versions={resetVersions}
      backup={plan.backupsKept > 0}
      small={quick}
      t={all.serverReset}
    />
  );
  // Keep refreshing while starting, or while a just-made payment is being confirmed.
  // (While starting, the panel's frame keeps refreshing.)
  // The payment page sends everyone back here, also after giving up, so thanks wait for the payment itself.
  const order = payment === "success"
    ? await db.payment.findFirst({ where: { serverId: server.id, chipIn: { is: null } }, orderBy: { createdAt: "desc" }, select: { status: true, paidAt: true, days: true } })
    : null;
  const thanks = order?.status === "PAID" && !!order.paidAt && order.paidAt.getTime() > Date.now() - 24 * 60 * 60 * 1000;
  const waiting = order?.status === "PENDING";
  // An extra for a free server (AI assistant, consoles, own domain): "pay again" would lead to buying a plan, which it doesn't need.
  const freeExtra = server.plan === "FREE" && order?.days === 0;
  // A running start offer (startOffer.ts), shown to the owner on their free servers.
  const offerEnds = server.plan === "FREE" && can("owner") ? await startOfferEnds(session.user.id) : null;
  // The renewal code sent with the reminder (renewCode.ts), until it's used or runs out.
  const renewCode = server.plan !== "FREE" && !server.autoRenew && can("owner") ? activeRenewCode(server) : null;
  // The "watch an ad" reward (adReward.ts): free servers, their owner, once Ad Manager is set up.
  const adsOn = !!AD_MANAGER_REWARDED_UNIT && server.plan === "FREE" && can("owner") && !unpaid;
  const watches = adsOn
    ? await db.adWatch.findMany({
        where: { serverId: server.id, createdAt: { gt: new Date(Date.now() - AD_WINDOW_MS) } },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      })
    : [];
  const adsLeft = Math.max(0, AD_WATCHES_PER_DAY - watches.length);

  return (
    <div className="stack">
      {thanks && <p className="notice success">{b.success}</p>}
      {waiting && (
        <p className="notice" role="status">
          {b.confirming} {freeExtra ? b.confirmingFree : can("owner") && <Link href={`/dashboard/servers/${server.id}/billing`}>{b.payAgain}</Link>}
        </p>
      )}
      {prezent === "ok" && server.plan !== "FREE" && <p className="notice success">{format(all.gifts.redeemed, { plan: all.plans[server.plan] })}</p>}
      {payment !== "success" && <TestPaymentNotice userId={session.user.id} all={all} locale={locale} serverId={server.id} />}
      {settings === "saved" && <p className="notice success">{all.settings.saved}</p>}
      {settings === "saved" && newWorld && newWorld === server.level && (
        <p className="notice warn">{format(all.settings.newWorld, { version: server.version, world: newWorld })}</p>
      )}
      {(settings === "saved" || typeChanged === "changed") && dropped && (
        <DroppedDialog list={dropped} t={all.plugins} />
      )}
      {typeChanged === "changed" && server.edition === "JAVA" && (
        <p className="notice success">{format(all.serverType.done, { type: kindLabel(server, all, latest), world: activeLevel(server) })}</p>
      )}
      {resetDone === "done" && server.edition === "JAVA" && (
        <p className="notice success">{format(all.serverReset.done, { type: kindLabel(server, all, latest) })}</p>
      )}
      {undo && undo in all.undoChange.results && (
        <p className={undo === "done" ? "notice success" : "notice warn"}>{all.undoChange.results[undo as keyof typeof all.undoChange.results]}</p>
      )}
      <UndoNotice server={server} all={all} locale={locale} owner={can("owner")} />
      {payment === "cancelled" && unpaid && <p className="notice">{b.cancelled}</p>}
      {live === "awaitingPayment" && !waiting && <p className="notice">{b.awaiting}</p>}
      {live === "suspended" && (
        <p className="notice warn">
          {format(b.suspended, {
            date: deletionDate(server).toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }),
          })}
        </p>
      )}
      {server.plan === "FREE" && server.deletionWarnedAt && can("owner") && (
        <div className="notice warn row">
          <span>
            {format(b.idleDelete, {
              days: idleDays(server),
              date: idleDeletionDate(server).toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }),
              starter: starterWeekPrice(currency, locale),
            })}
          </span>
          <Link className="button" href={`/dashboard/servers/${server.id}/billing`}>
            <ArrowUpCircle size={16} aria-hidden /> {b.keepServer}
          </Link>
        </div>
      )}
      {offerEnds && !server.deletionWarnedAt && (
        <div className="notice success row">
          <span className="stack-tight">
            <strong>{format(all.startOffer.title, { n: START_OFFER_DISCOUNT })}</strong>
            <span>
              {format(all.startOffer.text, {
                n: START_OFFER_DISCOUNT,
                date: offerEnds.toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }),
              })}
            </span>
          </span>
          <Link className="button" href={`/dashboard/servers/${server.id}/billing`}>
            <Gift size={16} aria-hidden /> {all.startOffer.button}
          </Link>
        </div>
      )}
      {renewCode && (
        <div className="notice success row">
          <span className="stack-tight">
            <strong>{format(b.renewCodeTitle, { n: RENEW_CODE_DISCOUNT })}</strong>
            <span>
              {format(b.renewCodeText, {
                n: RENEW_CODE_DISCOUNT,
                code: renewCode.code,
                until: renewCode.until.toLocaleDateString(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }),
              })}
            </span>
          </span>
          <Link className="button" href={`/dashboard/servers/${server.id}/billing?kod=${renewCode.code}`}>
            <Gift size={16} aria-hidden /> {b.renewCodeButton}
          </Link>
        </div>
      )}
      {live === "diskFull" && diskVars && (
        <p className="notice warn">
          {format(t.diskStopped, diskVars)} <Link href={`/dashboard/servers/${server.id}/files/disk`}>{all.files.disk.button}</Link>
        </p>
      )}
      {live !== "diskFull" && diskVars && (diskUsed ?? 0) > diskLimit && (
        <p className="notice warn">
          {format(t.diskOver, diskVars)} <Link href={`/dashboard/servers/${server.id}/files/disk`}>{all.files.disk.button}</Link>
        </p>
      )}
      {live === "sleeping" && (
        <p className="notice">{server.edition === "JAVA" ? t.sleepingJava : server.edition === "BEDROCK" ? t.sleepingBedrock : t.sleepingTerraria}</p>
      )}

      {server.edition === "JAVA" && live === "starting" && can("console") && (
        <StartSteps
          id={server.id}
          note={agent?.stopReason === "repairing" ? t.startSteps.repairing : agent?.stopReason === "queued" ? t.startSteps.queued : undefined}
          t={t.startSteps}
        />
      )}
      <div className="card stack">
        <div className="address-card join-box">
          <div className="join-main">
            {server.edition === "JAVA" ? (
              <Devices devices={[[Monitor, t.devices.computer]]} edition="Java" label={t.javaAddress} />
            ) : server.edition === "BEDROCK" ? (
              <Devices devices={bedrockDevices(t.devices)} edition="Bedrock" label={t.crossplayAddress} />
            ) : (
              <p className="address-label">{t.address}</p>
            )}
            <span className="join-line">
              <span className="address-value join-host">{breakable(host)}</span>
              {server.edition !== "JAVA" && (
                <span className="join-port">
                  {t.port} <strong>{port}</strong>
                </span>
              )}
            </span>
          </div>
          <span className="row">
            {/* "Zmień adres" outside Settings, leading with the own domain (Fiq, 2026-11-16). */}
            {server.edition === "JAVA" && can("owner") && (
              <Link className="button secondary small" href={`/dashboard/servers/${server.id}/address`}>
                {all.paidAddons.address.button}
              </Link>
            )}
            <CopyButton text={server.edition === "VALHEIM" || server.edition === "HYTALE" ? `${host}:${port}` : host} label={t.copy} copiedLabel={t.copied} />
            <ShareButton text={join.message} label={all.joinHelp.share} copied={all.joinHelp.shared} className="small" />
          </span>
        </div>
        {bedrock && (
          <div className="address-card join-box">
            <div className="join-main">
              <Devices devices={bedrockDevices(t.devices)} edition="Bedrock" label={t.crossplayAddress} />
              <span className="join-line">
                <span className="address-value join-host">{breakable(bedrock.host)}</span>
                <span className="join-port">
                  {t.port} <strong>{bedrock.port}</strong>
                </span>
              </span>
            </div>
            <span className="row">
              <CopyButton text={bedrock.host} label={t.copyAddress} copiedLabel={t.copied} />
              <CopyButton text={String(bedrock.port)} label={t.copyPort} copiedLabel={t.copied} />
            </span>
          </div>
        )}
        {server.edition === "JAVA" && !bedrock && (
          <div className="address-card join-box">
            <div className="join-main">
              <Devices devices={bedrockDevices(t.devices)} edition="Bedrock" label={t.crossplayAddress} />
              <span className="muted small">{canCrossplay(server) ? t.crossplayOff : t.crossplayNone}</span>
            </div>
            {canCrossplay(server) && can("settings") && !unpaid && (
              <Link className="button secondary small" href={`/dashboard/servers/${server.id}/settings#crossplay`}>
                {t.crossplayTurnOn}
              </Link>
            )}
          </div>
        )}
        <details className="join-help">
          <summary>{all.joinHelp.title}</summary>
          <ol>
            {join.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {join.phones && <p>{join.phones}</p>}
          {join.phones && !plan.alwaysOn && <p className="muted small">{t.crossplaySleeping}</p>}
        </details>
        {isOtherGame(server.edition) && live === "starting" && <p className="muted small">{og[server.edition === "VALHEIM" ? "valheim" : "hytale"].firstStart}</p>}
        {terrariaKind === "tshock" && can("console") && <p className="muted small">{tt.tshockSetup}</p>}
        {terrariaKind === "tmodloader" && <p className="muted small">{tt.tmodJoin}</p>}
        {terraria && live === "starting" && <p className="muted small">{terrariaKind === "tmodloader" ? tt.tmodFirstStart : tt.firstStart}</p>}
        {islandCommand && <p className="muted small">{format(t.islandHint, { command: islandCommand })}</p>}
        {kind === "modpack" && server.modpack && (
          <p className="muted small">
            {format(t.modpackInfo, {
              title: server.modpackTitle ?? server.modpack,
              version: server.modpackVersion ?? "",
              mc: server.version,
              loader: LOADER_NAMES[server.modpackLoader ?? ""] ?? server.modpackLoader ?? "",
            })}{" "}
            {t.modpackInstall}{" "}
            <a href={modpackPage(server.modpack, server.modpackVersionId, server.modpackSource)} target="_blank" rel="noreferrer">
              {t.modpackDownload}
            </a>
          </p>
        )}
        {isModLoader(kind) && (
          <p className="muted small">
            {format(t.modsInfo, {
              loader: LOADER_NAMES[kind],
              version,
            })}
          </p>
        )}
        <div className="meta">
          {server.edition === "JAVA" && can("owner") && !hasOwnDomain(server) && !hasMainAddress(server) && (
            <Link className="chip chip-go" href={`/dashboard/servers/${server.id}/address`}>
              <Globe size={15} aria-hidden /> {format(all.paidAddons.address.promoTitle, { price: formatPrice(ADDON_SPECS.domain.price[currency], currency, locale) })} <ChevronRight size={15} aria-hidden />
            </Link>
          )}
          {isMinecraft(server.edition) && live !== "awaitingPayment" && (
            <Link
              className="chip chip-go"
              href={`/narzedzia/status-serwera?${new URLSearchParams({ adres: port ? `${host}:${port}` : host, edycja: server.edition === "JAVA" ? "java" : "bedrock" })}`}
            >
              <Activity size={15} aria-hidden /> {t.checkFromOutside} <ChevronRight size={15} aria-hidden />
            </Link>
          )}
          {can("owner") && takesBedrockPlayers(server) && !server.xbox && (
            <Link className="chip chip-go" href={`/dashboard/servers/${server.id}/xbox`}>
              <Joystick size={15} aria-hidden /> {all.quick.consoles} <ChevronRight size={15} aria-hidden />
            </Link>
          )}
        </div>
      </div>

      {quick && (
        <section className="card stack">
          <div className="row">
            <h2 className="quick-title">
              {all.quick.title} <span>{all.quick.hint}</span>
            </h2>
            <span className="row-actions">
              {reset}
              <Link className="button secondary small quick-all" href={`/dashboard/servers/${server.id}/settings`}>
                {all.quick.all}
              </Link>
            </span>
          </div>
          <QuickSettings
            id={server.id}
            running={live === "online" || live === "starting" || live === "restarting" || live === "unknown"}
            java={server.edition === "JAVA"}
            gameMode={server.gameMode as GameMode}
            forceGamemode={server.forceGamemode}
            difficulty={server.difficulty as Difficulty}
            hardcore={server.hardcore}
            pvp={server.pvp}
            maxPlayers={{ value: maxPlayersFor(server, plan) || serverPlayerLimit(server, plan), max: serverPlayerLimit(server, plan) }}
            nonPremium={
              canRunNonPremium(server)
                ? { on: !server.onlineMode, warnOn: `${loginHint} ${all.settings.nonPremiumHint}`, warnOff: all.settings.nonPremiumHint }
                : null
            }
            whitelist={server.whitelist ? server.whitelistPlayers.length : null}
            motd={motdVisible(server.motd)}
            disk={
              diskUsed === undefined
                ? null
                : { text: formatDiskUse(diskUsed, diskLimit, locale), percent: (diskUsed / diskLimit) * 100, open: can("files") }
            }
            t={{
              modes: all.settings.modes,
              difficulties: all.settings.difficulties,
              errors: all.settings.errors,
              quick: all.quick,
              hardcore: all.settings.hardcore,
            }}
          />
        </section>
      )}

      <div className="card row">
        <span>
          <strong>{all.plans[server.plan]}</strong>{" "}
          <span className="muted">
            ·{" "}
            {server.plan === "FREE"
              ? b.freeForever
              : server.paidUntil
                ? format(server.paidUntil > new Date() ? b.paidUntil : b.expiredOn, {
                    date: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeZone: "Europe/Warsaw" }).format(server.paidUntil),
                  })
                : t.live.awaitingPayment}
          </span>
        </span>
        {can("owner") && (
          <span className="row">
            {canUpgrade(server) && (
              <Link className="button" href={`/dashboard/servers/${server.id}/upgrade`}>
                <ArrowUpCircle size={16} aria-hidden /> {all.upgrade.open}
              </Link>
            )}
            <Link className={`button${unpaid ? "" : " secondary"}`} href={`/dashboard/servers/${server.id}/billing`}>
              {unpaid ? b.pay : b.manage}
            </Link>
          </span>
        )}
      </div>

      {adsOn && (
        <AdReward
          id={server.id}
          unit={AD_MANAGER_REWARDED_UNIT}
          level={adBoostLevel(server)}
          until={adBoostLevel(server) > 0 ? server.adBoostUntil!.toISOString() : null}
          left={adsLeft}
          nextAt={adsLeft === 0 && watches[0] ? new Date(watches[0].createdAt.getTime() + AD_WINDOW_MS).toISOString() : null}
          running={live === "online" || live === "starting"}
          locale={locale}
          t={all.adReward}
        />
      )}

      {!unpaid && !classic && (
        <Stats
          id={server.id}
          java={server.edition === "JAVA"}
          running={live === "online" || live === "starting" || live === "restarting"}
          memoryMb={server.memoryMb + adBonus(server).memoryMb}
          locale={locale}
          t={t.stats}
        />
      )}

      {!quick && (
        <div className="card row">
          <span>
            <strong>{all.settings.title}</strong> <span className="muted">· {settingsSummary}</span>
            {diskVars && (
              <span className="disk-line muted small">
                {t.disk}: {format(t.diskUsage, diskVars)}
                {can("files") && (
                  <>
                    {" · "}
                    <Link href={`/dashboard/servers/${server.id}/files/disk`}>{all.files.disk.button}</Link>
                  </>
                )}
              </span>
            )}
          </span>
          <span className="row-actions">
            {reset}
            {can("settings") && (
              <Link className="button secondary" href={`/dashboard/servers/${server.id}/settings`}>
                {all.settings.edit}
              </Link>
            )}
          </span>
        </div>
      )}

      {classic && <ClassicOverview server={server} live={live} can={can} locale={locale} />}

      {waiting && <AutoRefresh />}
    </div>
  );
}

// Lets a long address wrap before a dot on narrow screens instead of mid-word.
type DeviceNames = { computer: string; phone: string; console: string; windows: string };

function bedrockDevices(d: DeviceNames): [LucideIcon, string][] {
  return [
    [Smartphone, d.phone],
    [Gamepad2, d.console],
    [Laptop, d.windows],
  ];
}

/** Device icons above a join address, so players see at a glance which address is theirs (Fiq, 2026-12-19). */
function Devices({ devices, edition, label }: { devices: [LucideIcon, string][]; edition: string; label: string }) {
  return (
    <div className="join-devices" role="group" aria-label={label}>
      {devices.map(([Icon, name]) => (
        <span key={name} className="join-device">
          <Icon size={14} aria-hidden />
          <span>{name}</span>
        </span>
      ))}
      <span className="join-edition">{edition}</span>
    </div>
  );
}

function breakable(host: string) {
  return host.split(".").map((part, i) => (i === 0 ? part : <span key={i}><wbr />.{part}</span>));
}
