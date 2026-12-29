import { isIPv4, isIPv6 } from "node:net";

// Takes out of the diagnostics (./diag.ts) what nobody needs for finding a fault:
// addresses of players, passwords and keys, and most of each e-mail address.

const HIDDEN = "[ukryte]";
const EMAIL = /([A-Za-z0-9_%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;
const IPV4 = /(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.]*\d)/g;
const IPV6 = /(?<![\w:])[0-9A-Fa-f:]*:[0-9A-Fa-f:]*:[0-9A-Fa-f:.]*(?![\w:])/g;
// password=x, "token": "x", rcon.password: x, API_KEY=x
const NAMED_SECRET = /((?:passw(?:or)?d|has[lł]o|secret|token|api[_-]?key|private[_-]?key|authorization)[\w.-]*["']?\s*[=:]\s*)(?:"[^"]*"|'[^']*'|(?:Bearer\s+)?[^\s,;"'}]+)/gi;
const URL_PASSWORD = /(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g;
// What players type to log in: /login x, /register x x
const LOGIN_COMMAND = /(^|[\s"'`:(])(\/(?:authme:)?(?:login|log|l|register|reg|changepassword|changepass|unregister|premium)\s+)[^\n]+/gi;
const BEARER = /\bBearer\s+[\w.~+/=-]{8,}/gi;

/** The site's own secrets, wherever they'd turn up: the values of its settings named like one, and the machines' tokens. */
function ownSecrets(): string[] {
  const values = Object.entries(process.env).flatMap(([name, value]) => (value && /SECRET|TOKEN|KEY|PASS|DATABASE_URL/.test(name) ? [value] : []));
  for (const [, token] of (process.env.NODES ?? "").matchAll(/"token"\s*:\s*"([^"]+)"/g)) values.push(token);
  return [...new Set(values)].filter((v) => v.length >= 8).sort((a, b) => b.length - a.length);
}

const localAddress = (ip: string) => ip === "0.0.0.0" || ip.startsWith("127.") || ip === "::" || ip === "::1";

export function redactText(text: string, secrets: string[] = ownSecrets()): string {
  for (const s of secrets) if (text.includes(s)) text = text.replaceAll(s, HIDDEN);
  return text
    .replace(URL_PASSWORD, `$1${HIDDEN}@`)
    .replace(LOGIN_COMMAND, `$1$2${HIDDEN}`)
    .replace(BEARER, `Bearer ${HIDDEN}`)
    .replace(NAMED_SECRET, `$1${HIDDEN}`)
    .replace(EMAIL, "$1***@$2")
    .replace(IPV4, (ip) => (isIPv4(ip) && !localAddress(ip) ? "[ip]" : ip))
    .replace(IPV6, (ip) => (isIPv6(ip) && !localAddress(ip) ? "[ip]" : ip));
}

/** The same for every text in an answer, however deep. */
export function redact(value: unknown, secrets: string[] = ownSecrets()): unknown {
  if (typeof value === "string") return redactText(value, secrets);
  if (Array.isArray(value)) return value.map((v) => redact(v, secrets));
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, secrets)]));
  return value;
}
