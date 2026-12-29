"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ChevronDown, ChevronRight, Gamepad2, HardDrive, KeyRound, ListChecks, MessageSquareText, Skull, Swords, Users } from "lucide-react";
import type { Messages } from "@/i18n/messages";
import { DIFFICULTIES, GAME_MODES, type Difficulty, type GameMode } from "@/lib/settings";
import { lightUp } from "./lightUp";
import { ChoiceEdit, LimitEdit } from "./quickEdit";
import QuickPop from "./QuickPop";

type Props = {
  id: string;
  running: boolean;
  java: boolean;
  gameMode: GameMode;
  forceGamemode: boolean;
  difficulty: Difficulty;
  hardcore: boolean;
  pvp: boolean;
  maxPlayers: { value: number; max: number };
  /** Null where the server's type or version can't run it. */
  nonPremium: { on: boolean; warnOn: string; warnOff: string } | null;
  whitelist: number | null; // how many names, or null when it's off
  motd: string;
  disk: { text: string; percent: number; /** Whether this person may open the Files page. */ open: boolean } | null;
  t: Pick<Messages["settings"], "modes" | "difficulties" | "errors"> & { quick: Messages["quick"]; hardcore: string };
};

/** The settings people change most, each on a tile that says what it is now and changes it on a click. */
export default function QuickSettings({ id, running, java, gameMode, forceGamemode, difficulty, hardcore, pvp, maxPlayers, nonPremium, whitelist, motd, disk, t }: Props) {
  const q = t.quick;
  const edit = { id, running, t };
  const settings = `/dashboard/servers/${id}/settings`;
  // A longer edit (names, colours) has its own field in Settings: the click goes straight to it.
  const jump = (Icon: LucideIcon, label: string, value: string, field: string) => (
    <Link className="quick-tile" href={settings} onClick={() => lightUp(settings, { field })}>
      <Tile Icon={Icon} label={label} value={value} />
      <ChevronRight size={14} aria-hidden className="quick-tile-go" />
    </Link>
  );
  const pop = (Icon: LucideIcon, label: string, value: string, children: (close: () => void) => React.ReactNode) => (
    <QuickPop
      className="quick-tile"
      title={label}
      fallback={settings}
      button={
        <>
          <Tile Icon={Icon} label={label} value={value} />
          <ChevronDown size={14} aria-hidden className="quick-tile-go" />
        </>
      }
    >
      {children}
    </QuickPop>
  );

  return (
    <div className="quick-tiles">
      {pop(Gamepad2, q.labels.gameMode, t.modes[gameMode], (close) => (
        <ChoiceEdit
          {...edit}
          close={close}
          value={gameMode}
          choices={GAME_MODES.map((m) => ({ value: m, label: t.modes[m] }))}
          change={(v) => ({ gameMode: v })}
          note={forceGamemode ? undefined : q.gameModeNote}
        />
      ))}
      {hardcore
        ? jump(Skull, q.labels.difficulty, t.hardcore, "hardcore")
        : pop(Skull, q.labels.difficulty, t.difficulties[difficulty], (close) => (
            <ChoiceEdit
              {...edit}
              close={close}
              value={difficulty}
              choices={DIFFICULTIES.map((d) => ({ value: d, label: t.difficulties[d] }))}
              change={(v) => ({ difficulty: v })}
            />
          ))}
      {java &&
        pop(Swords, q.labels.pvp, pvp ? q.on : q.off, (close) => (
          <ChoiceEdit
            {...edit}
            close={close}
            value={pvp}
            choices={[
              { value: true, label: q.on, hint: q.pvpOn },
              { value: false, label: q.off, hint: q.pvpOff },
            ]}
            change={(v) => ({ pvp: v })}
          />
        ))}
      {pop(Users, q.labels.maxPlayers, String(maxPlayers.value), (close) => (
        <LimitEdit {...edit} close={close} value={maxPlayers.value} max={maxPlayers.max} />
      ))}
      {nonPremium &&
        pop(KeyRound, q.labels.nonPremium, nonPremium.on ? q.on : q.off, (close) => (
          <ChoiceEdit
            {...edit}
            close={close}
            value={nonPremium.on}
            choices={[
              { value: true, label: q.on, hint: q.nonPremiumOn, warning: nonPremium.warnOn },
              { value: false, label: q.off, hint: q.nonPremiumOff, warning: nonPremium.warnOff },
            ]}
            change={(v) => ({ nonPremium: v })}
          />
        ))}
      {jump(ListChecks, q.labels.whitelist, whitelist === null ? q.whitelistOff : q.whitelistOn.replace("{n}", String(whitelist)), "whitelist")}
      {jump(MessageSquareText, q.labels.motd, motd || q.motdEmpty, "motd")}
      {disk?.open && (
        <Link className="quick-tile" href={`/dashboard/servers/${id}/files/disk`}>
          <Tile Icon={HardDrive} label={q.labels.disk} value={disk.text} percent={disk.percent} />
          <ChevronRight size={14} aria-hidden className="quick-tile-go" />
        </Link>
      )}
      {disk && !disk.open && (
        <div className="quick-tile">
          <Tile Icon={HardDrive} label={q.labels.disk} value={disk.text} percent={disk.percent} />
        </div>
      )}
    </div>
  );
}

function Tile({ Icon, label, value, percent }: { Icon: LucideIcon; label: string; value: string; percent?: number }) {
  return (
    <>
      <span className="tone-tile" aria-hidden>
        <Icon size={18} />
      </span>
      <span className="quick-tile-text">
        <small>{label}</small>
        <strong>{value}</strong>
        {percent !== undefined && (
          <span className={percent > 90 ? "quick-tile-bar full" : "quick-tile-bar"} aria-hidden>
            <span style={{ transform: `scaleX(${Math.min(percent, 100) / 100})` }} />
          </span>
        )}
      </span>
    </>
  );
}
