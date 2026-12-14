// When to buy the next game machine, read from what the machines report now.
//
// Three things run out, and each has its own threshold:
// - plans sold (paid memory up to the overbook limit): new paid servers are refused at 100%;
// - real RAM (what servers really use): above ~85% Java starts swapping or gets OOM-killed;
// - room to wake free servers: a free start needs ~2 GB plus 10% of the machine free.
// A machine takes a few days to order and set up, so "buy" fires well before any of them is at the end.

export type ScalingMachine = {
  id: string;
  sold: number; // MB of plans held there
  limit: number; // MB it may sell (memory limit × overbook), 0 = no limit
  host: {
    cpus: number;
    load: [number, number, number];
    memoryTotalMb: number;
    memoryAvailableMb: number;
    diskTotalMb: number;
    diskFreeMb: number;
  } | null;
};

export type ScalingLevel = "ok" | "watch" | "buy";

export type ScalingAdvice = {
  level: ScalingLevel;
  reasons: { key: ScalingReason; value?: number; machine?: string }[];
};

export type ScalingReason =
  | "soldHigh" // all machines together: % of plans sold
  | "soldWatch"
  | "ramHigh" // all machines together: % of real RAM used
  | "ramWatch"
  | "freeRoom" // machines that can still wake a free server
  | "machineRam" // one machine: real RAM too high, move servers off or lower its overbook
  | "machineCpu" // one machine: busier than its cores
  | "machineDisk"; // one machine: disk nearly full

export const SOLD_BUY = 0.85;
export const SOLD_WATCH = 0.7;
export const RAM_BUY = 0.8;
export const RAM_WATCH = 0.7;
export const MACHINE_RAM = 0.9;
export const MACHINE_DISK = 0.85;
/** Fewer machines than this with room for a free start means free players will soon wait in the queue. */
export const FREE_ROOM_MIN = 2;

function roomForFree(h: NonNullable<ScalingMachine["host"]>) {
  return h.memoryAvailableMb >= 1536 + 512 + Math.max(1024, h.memoryTotalMb / 10) && h.diskFreeMb >= 10 * 1024;
}

export function scalingAdvice(machines: ScalingMachine[]): ScalingAdvice {
  const reasons: ScalingAdvice["reasons"] = [];
  let level: ScalingLevel = "ok";
  const raise = (to: ScalingLevel) => {
    if (to === "buy" || (to === "watch" && level === "ok")) level = to;
  };

  const limited = machines.filter((m) => m.limit > 0);
  const limit = limited.reduce((s, m) => s + m.limit, 0);
  if (limit > 0) {
    const sold = limited.reduce((s, m) => s + m.sold, 0) / limit;
    const pct = Math.round(sold * 100);
    if (sold >= SOLD_BUY) {
      raise("buy");
      reasons.push({ key: "soldHigh", value: pct });
    } else if (sold >= SOLD_WATCH) {
      raise("watch");
      reasons.push({ key: "soldWatch", value: pct });
    }
  }

  const up = machines.filter((m) => m.host);
  const total = up.reduce((s, m) => s + m.host!.memoryTotalMb, 0);
  if (total > 0) {
    const used = 1 - up.reduce((s, m) => s + m.host!.memoryAvailableMb, 0) / total;
    const pct = Math.round(used * 100);
    if (used >= RAM_BUY) {
      raise("buy");
      reasons.push({ key: "ramHigh", value: pct });
    } else if (used >= RAM_WATCH) {
      raise("watch");
      reasons.push({ key: "ramWatch", value: pct });
    }
  }

  const roomy = up.filter((m) => roomForFree(m.host!)).length;
  if (up.length > 0 && roomy < FREE_ROOM_MIN) {
    raise(roomy === 0 ? "buy" : "watch");
    reasons.push({ key: "freeRoom", value: roomy });
  }

  for (const m of up) {
    const h = m.host!;
    const ram = 1 - h.memoryAvailableMb / h.memoryTotalMb;
    if (ram >= MACHINE_RAM) {
      raise("watch");
      reasons.push({
        key: "machineRam",
        machine: m.id,
        value: Math.round(ram * 100),
      });
    }
    if (h.load[2] > h.cpus) {
      raise("watch");
      reasons.push({
        key: "machineCpu",
        machine: m.id,
        value: Math.round((h.load[2] / h.cpus) * 100),
      });
    }
    const disk = h.diskTotalMb > 0 ? 1 - h.diskFreeMb / h.diskTotalMb : 0;
    if (disk >= MACHINE_DISK) {
      raise("watch");
      reasons.push({
        key: "machineDisk",
        machine: m.id,
        value: Math.round(disk * 100),
      });
    }
  }

  return { level, reasons };
}
