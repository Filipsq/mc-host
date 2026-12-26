import Link from "next/link";
import type { ReactNode } from "react";
import type { Server } from "@prisma/client";
import { ChevronRight, Users, Zap } from "lucide-react";
import { allows, type ServerAccess, type ServerNeed } from "@/lib/access";
import { offeredVersions } from "@/lib/addonVersions";
import type { ServerMetrics } from "@/lib/agent";
import { isModLoader } from "@/lib/modpacks";
import { isMinecraft } from "@/lib/otherGames";
import { planById } from "@/lib/plans";
import { serverIcon } from "@/lib/serverIcon";
import { shownVersion } from "@/lib/serverType";
import { maxPlayersFor, serverPlayerLimit } from "@/lib/settings";
import { canUpgrade } from "@/lib/upgrade";
import { canChangeFiles } from "@/lib/files";
import { format, type Messages } from "@/i18n/messages";
import HeadIcon from "./HeadIcon";
import HeadName from "./HeadName";
import PlayersMenu from "./PlayersMenu";
import VersionMenu from "./VersionMenu";

type Props = {
  server: Server;
  access: ServerAccess;
  /** What it runs, for people: "Klasyczny · Najnowsza (26.4.1)". */
  gameLabel: string;
  latest?: string;
  players: ServerMetrics | null;
  /** The state badge, first in the row under the name. */
  badge?: ReactNode;
  all: Messages;
};

/**
 * The server's picture, name, version, plan and players at the top of its
 * panel. Each one that can be changed is a button that changes it right here;
 * for people without the right to, it's plain text.
 */
export default async function HeadTitle({ server, access, gameLabel, latest, players, badge, all }: Props) {
  const can = (need: ServerNeed) => allows(access, need);
  const base = `/dashboard/servers/${server.id}`;
  const p = all.panel;
  const settings = can("settings") && server.status !== "AWAITING_PAYMENT" && server.status !== "SUSPENDED";
  const java = server.edition === "JAVA";
  const [icon, versions] = await Promise.all([serverIcon(server), java && settings ? offeredVersions(server.kind) : ([] as string[])]);
  const plan = planById(server.plan);
  const limit = serverPlayerLimit(server, plan);
  const planLabel = `${all.plans[server.plan]} · ${server.memoryMb / 1024} GB RAM`;
  const playersLabel = players && format(p.players, { n: players.online ?? players.players.length, max: players.maxPlayers ?? maxPlayersFor(server, plan) });
  const s = all.settings;
  const q = all.quick;
  const note =
    server.kind === "modpack"
      ? format(s.versionModpack, { mc: server.version, title: server.modpackTitle ?? server.modpack ?? "", version: server.modpackVersion ?? "" })
      : server.kind === "skyblock" || server.kind === "oneblock"
        ? format(s.versionGameMode, { kind: all.server.kinds[server.kind] })
        : undefined;

  return (
    <div className="server-head-title">
      <HeadIcon id={server.id} edition={server.edition} icon={icon} editable={java && settings && canChangeFiles(server)} t={{ change: q.changeIcon, saved: q.iconSaved, invalid: s.iconInvalid, failed: q.failed }} />
      <div>
        <HeadName id={server.id} name={server.name} editable={can("owner")} t={{ button: s.rename.button, name: s.rename.name, save: q.saveName, cancel: q.cancel, failed: q.failed, errors: s.rename.errors }} />
        <div className="meta">
          {badge}
          {java && settings ? (
            <VersionMenu
              id={server.id}
              label={gameLabel}
              // One no longer offered stays on the list while the server runs it.
              versions={versions.length === 0 || versions.includes(server.version) ? versions : [server.version, ...versions]}
              version={server.version}
              latestLabel={shownVersion("LATEST", s.latest, latest)}
              note={note}
              modLoader={isModLoader(server.kind)}
              links={{ type: can("owner") ? `${base}/type` : undefined, pack: can("owner") && server.kind === "modpack" ? `${base}/modpack` : undefined }}
              t={{
                version: s.version,
                versionConfirmTitle: s.versionConfirmTitle,
                versionConfirmSubmit: s.versionConfirmSubmit,
                versionConfirm: s.versionConfirm,
                modsVersionConfirm: s.modsVersionConfirm,
                downgradeConfirm: s.downgradeConfirm,
                errors: s.errors,
                type: all.serverType.pageTitle,
                pack: all.modpackPage.navChange,
                failed: q.failed,
              }}
            />
          ) : (
            <span className="chip">{gameLabel}</span>
          )}
          {can("owner") ? (
            <Link className="chip chip-go" data-tone="plan" href={`${base}/${canUpgrade(server) ? "upgrade" : "billing"}`} title={canUpgrade(server) ? p.upgrade : all.billing.title}>
              <Zap size={15} aria-hidden /> {planLabel} <ChevronRight size={15} aria-hidden />
            </Link>
          ) : (
            <span className="chip">{planLabel}</span>
          )}
          {players &&
            (settings && isMinecraft(server.edition) ? (
              <PlayersMenu
                id={server.id}
                label={playersLabel!}
                names={players.players}
                others={(players.online ?? 0) - players.players.length}
                limit={{ value: maxPlayersFor(server, plan) || limit, max: limit }}
                title={p.playersLabel}
                t={{ quick: q, errors: s.errors }}
              />
            ) : (
              <span className="chip" title={p.playersLabel}>
                <Users size={14} aria-hidden /> {playersLabel}
              </span>
            ))}
        </div>
      </div>
    </div>
  );
}
