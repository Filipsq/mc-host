import type { Server } from "@prisma/client";
import { diskGbFor } from "./addons";

// A server's files may take its plan's disk space. The agent enforces it (see
// agent/disk.go): uploads can't go over, and a server the game grows more than
// a tenth past it is stopped until its owner makes room.

/** The server's disk space in MB (its plan's, plus the disk add-on), as the agent is told. */
export const diskLimitMb = (s: Pick<Server, "plan" | "addons">) => diskGbFor(s) * 1024;

/** Where the agent stops a server: a tenth over its limit (hardDiskLimit in the agent). */
export const hardDiskLimitMb = (limitMb: number) => limitMb + Math.floor(limitMb / 10);

/** "350 MB", "1.2 GB": megabytes under a gigabyte, else gigabytes to one decimal. */
export function formatMb(mb: number, locale: string) {
  const gb = mb >= 1024;
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: gb ? "gigabyte" : "megabyte",
    unitDisplay: "short",
    maximumFractionDigits: gb ? 1 : 0,
  }).format(gb ? mb / 1024 : mb);
}

/** "0.9 / 20 GB": how much of its disk a server takes, short enough for a tile. */
export const formatDiskUse = (usedMb: number, limitMb: number, locale: string) =>
  `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(usedMb / 1024)} / ${formatMb(limitMb, locale)}`;
