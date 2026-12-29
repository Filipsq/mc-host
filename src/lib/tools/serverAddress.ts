// Reading a server address typed by a person, and deciding which IPs the status check may
// contact. Pure, so it can be tested and shared by the page and the API route.

export type Edition = "java" | "bedrock";

export type ParsedAddress = { host: string; port: number | null };

/**
 * "play.example.pl", "play.example.pl:25566", "1.2.3.4:19132", "[2001:db8::1]:25565",
 * also pasted with a scheme or spaces. Null when it can't be a server address.
 */
export function parseAddress(input: string): ParsedAddress | null {
  let s = input.trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, "").replace(/\/.*$/, "");
  if (!s || s.length > 255) return null;
  let host = s;
  let port: number | null = null;
  const v6 = /^\[([0-9a-f:.]+)\](?::(\d{1,5}))?$/.exec(s);
  if (v6) {
    host = v6[1];
    port = v6[2] ? Number(v6[2]) : null;
  } else if ((s.match(/:/g) ?? []).length === 1) {
    const [h, p] = s.split(":");
    if (!/^\d{1,5}$/.test(p)) return null;
    host = h;
    port = Number(p);
  } else if (s.includes(":")) {
    // A bare IPv6 address without brackets has no port.
    if (!/^[0-9a-f:.]+$/.test(s)) return null;
  }
  if (port !== null && (port < 1 || port > 65535)) return null;
  if (!s.includes(":") || v6) {
    if (!/^[a-z0-9.-]+$/.test(host) && !v6) return null;
    if (!v6 && (host.startsWith(".") || host.endsWith(".") || host.includes(".."))) return null;
  }
  return { host, port };
}

const v4ToInt = (ip: string) => ip.split(".").reduce((n, p) => n * 256 + Number(p), 0);

const PRIVATE_V4: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3], // multicast and reserved, up to 255.255.255.255
];

/** Whether the check may contact this IP: never our own machines' private network or the host itself. */
export function isPublicIp(ip: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const n = v4ToInt(ip);
    return !PRIVATE_V4.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return ((n & mask) >>> 0) === ((v4ToInt(base) & mask) >>> 0);
    });
  }
  // Only global unicast 2000::/3 is on the internet. That leaves out ::1, private fc00::/7,
  // link-local fe80::/10 and every way of writing an IPv4 address inside ::/3 (::ffff:7f00:1).
  const v6 = ip.toLowerCase();
  if (!/^[23][0-9a-f]{3}:/.test(v6)) return false;
  // 6to4 (2002::/16) and Teredo (2001::/32) carry an IPv4 address too.
  return !v6.startsWith("2002:") && !/^2001:(0{1,4})?:/.test(v6);
}

export const DEFAULT_PORT: Record<Edition, number> = { java: 25565, bedrock: 19132 };
