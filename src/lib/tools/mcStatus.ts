import "server-only";
import dgram from "node:dgram";
import { lookup, resolveSrv } from "node:dns/promises";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { DEFAULT_PORT, isPublicIp, type Edition } from "./serverAddress";

// Asks a Minecraft server for its server-list entry, the way the game does before joining:
// Java over TCP (handshake, status request, ping), Bedrock over UDP (RakNet unconnected ping).
// Only public IPs are contacted, so nobody can use the page to probe our own machines.

const TIMEOUT_MS = 5000;
const MAX_RESPONSE = 512 * 1024; // a status with a big icon is ~30 KB; anything near this is not a Minecraft server

export type StatusResult =
  | {
      online: true;
      edition: Edition;
      ip: string;
      port: number;
      srv: boolean;
      latencyMs: number;
      version: string;
      protocol: number | null;
      players: { online: number; max: number; sample: string[] };
      /** The description: a plain string with § codes, or Minecraft's JSON text. */
      description: unknown;
      favicon: string | null;
    }
  | { online: false; reason: "dns" | "private" | "offline" | "timeout" | "invalid"; ip?: string; port?: number };

const varint = (n: number) => {
  const out: number[] = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
};

const packet = (id: number, ...parts: Buffer[]) => {
  const body = Buffer.concat([varint(id), ...parts]);
  return Buffer.concat([varint(body.length), body]);
};

/** Reads a VarInt at `at`; null when the buffer ends first. */
function readVarint(buf: Buffer, at: number): { value: number; next: number } | null {
  let value = 0;
  for (let i = 0; i < 5; i++) {
    if (at + i >= buf.length) return null;
    const b = buf[at + i];
    value |= (b & 0x7f) << (7 * i);
    if (!(b & 0x80)) return { value, next: at + i + 1 };
  }
  throw new Error("varint too long");
}

async function resolve(host: string): Promise<string | null> {
  if (net.isIP(host)) return host;
  try {
    const all = await lookup(host, { all: true });
    // Prefer IPv4: most home and server networks reach it.
    return (all.find((a) => a.family === 4) ?? all[0])?.address ?? null;
  } catch {
    return null;
  }
}

async function javaTarget(host: string, port: number | null) {
  if (port === null && !net.isIP(host)) {
    try {
      const [srv] = await resolveSrv(`_minecraft._tcp.${host}`);
      if (srv) return { host: srv.name, port: srv.port, srv: true };
    } catch {
      // No SRV record: the usual port on the same name.
    }
  }
  return { host, port: port ?? DEFAULT_PORT.java, srv: false };
}

export function javaPing(ip: string, port: number, hostForHandshake: string): Promise<StatusResult> {
  return new Promise((done) => {
    const socket = net.connect({ host: ip, port });
    let buf = Buffer.alloc(0);
    let status: Record<string, unknown> | null = null;
    let sentAt = 0;
    const start = Date.now();
    const finish = (r: StatusResult) => {
      clearTimeout(timer);
      socket.destroy();
      done(r);
    };
    const timer = setTimeout(() => finish(status ? online(Date.now() - start) : { online: false, reason: "timeout", ip, port }), TIMEOUT_MS);
    const online = (latencyMs: number): StatusResult => {
      clearTimeout(timer);
      const s = status ?? {};
      const version = (s.version ?? {}) as { name?: unknown; protocol?: unknown };
      const players = (s.players ?? {}) as { online?: unknown; max?: unknown; sample?: unknown };
      const sample = Array.isArray(players.sample)
        ? players.sample.map((p) => String((p as { name?: unknown })?.name ?? "")).filter(Boolean).slice(0, 12)
        : [];
      const favicon = typeof s.favicon === "string" && s.favicon.startsWith("data:image/png;base64,") ? s.favicon : null;
      return {
        online: true,
        edition: "java",
        ip,
        port,
        srv: false,
        latencyMs,
        version: String(version.name ?? "").slice(0, 80),
        protocol: typeof version.protocol === "number" ? version.protocol : null,
        players: { online: Number(players.online) || 0, max: Number(players.max) || 0, sample },
        description: s.description ?? "",
        favicon,
      };
    };

    socket.setNoDelay(true);
    socket.on("connect", () => {
      const host = Buffer.from(hostForHandshake, "utf8");
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(port);
      // Protocol -1 asks for the status without claiming a game version.
      socket.write(packet(0x00, varint(-1), varint(host.length), host, portBuf, varint(1)));
      socket.write(packet(0x00));
    });
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > MAX_RESPONSE) return finish({ online: false, reason: "invalid", ip, port });
      try {
        while (true) {
          const len = readVarint(buf, 0);
          if (!len || buf.length < len.next + len.value) return;
          const body = buf.subarray(len.next, len.next + len.value);
          buf = buf.subarray(len.next + len.value);
          const id = readVarint(body, 0);
          if (!id) return finish({ online: false, reason: "invalid", ip, port });
          if (id.value === 0x00 && !status) {
            const strLen = readVarint(body, id.next);
            if (!strLen) return finish({ online: false, reason: "invalid", ip, port });
            status = JSON.parse(body.subarray(strLen.next, strLen.next + strLen.value).toString("utf8"));
            const payload = Buffer.alloc(8);
            payload.writeBigInt64BE(BigInt(Date.now()));
            sentAt = Date.now();
            socket.write(packet(0x01, payload));
          } else if (id.value === 0x01 && status) {
            return finish(online(Date.now() - sentAt));
          }
        }
      } catch {
        finish({ online: false, reason: "invalid", ip, port });
      }
    });
    // Some servers (and our sleeping-server answer) close before the ping: the status alone is enough.
    socket.on("close", () => finish(status ? online(Date.now() - start) : { online: false, reason: "offline", ip, port }));
    socket.on("error", () => finish(status ? online(Date.now() - start) : { online: false, reason: "offline", ip, port }));
  });
}

const RAKNET_MAGIC = Buffer.from("00ffff00fefefefefdfdfdfd12345678", "hex");

export function bedrockPing(ip: string, port: number): Promise<StatusResult> {
  return new Promise((done) => {
    const socket = dgram.createSocket(net.isIPv6(ip) ? "udp6" : "udp4");
    const start = Date.now();
    let settled = false;
    const finish = (r: StatusResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.close();
      done(r);
    };
    const timer = setTimeout(() => finish({ online: false, reason: "timeout", ip, port }), TIMEOUT_MS);
    socket.on("message", (msg) => {
      // 0x1c, time (8), server GUID (8), magic (16), string length (2), then the string.
      if (msg[0] !== 0x1c || msg.length < 35) return;
      const text = msg.subarray(35, 35 + msg.readUInt16BE(33)).toString("utf8");
      const f = text.split(";");
      if (f[0] !== "MCPE" && f[0] !== "MCEE") return finish({ online: false, reason: "invalid", ip, port });
      finish({
        online: true,
        edition: "bedrock",
        ip,
        port,
        srv: false,
        latencyMs: Date.now() - start,
        version: (f[3] ?? "").slice(0, 40),
        protocol: Number(f[2]) || null,
        players: { online: Number(f[4]) || 0, max: Number(f[5]) || 0, sample: [] },
        description: [f[1], f[7]].filter(Boolean).join("\n"),
        favicon: null,
      });
    });
    socket.on("error", () => finish({ online: false, reason: "offline", ip, port }));
    const time = Buffer.alloc(8);
    time.writeBigInt64BE(BigInt(Date.now()));
    const ping = Buffer.concat([Buffer.from([0x01]), time, RAKNET_MAGIC, randomBytes(8)]);
    // UDP may drop a packet, so ask twice.
    socket.send(ping, port, ip);
    setTimeout(() => !settled && socket.send(ping, port, ip), 1000);
  });
}

/** The server-list entry of a Java or Bedrock server at host[:port]. */
export async function serverStatus(edition: Edition, host: string, port: number | null): Promise<StatusResult> {
  const target = edition === "java" ? await javaTarget(host, port) : { host, port: port ?? DEFAULT_PORT.bedrock, srv: false };
  const ip = await resolve(target.host);
  if (!ip) return { online: false, reason: "dns" };
  if (!isPublicIp(ip)) return { online: false, reason: "private" };
  const result = edition === "java" ? await javaPing(ip, target.port, host) : await bedrockPing(ip, target.port);
  return result.online ? { ...result, srv: target.srv } : result;
}
