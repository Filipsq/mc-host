// What the AI assistant may do only after the owner clicked "Pozwól"
// (asystent/run.ts). The model is told to ask, but it also reads player chat,
// plugin descriptions and files, and text there could talk it into things. So
// the panel itself holds back what gives someone power over the server or can't
// be undone, whatever the model thinks it was told.

/**
 * A console command and the commands inside it: after `execute ... run`, in an
 * NPC's or command block's action, or on another line; without the slash and
 * the namespace.
 */
function commandParts(command: string): string[] {
  return command
    .split(/\brun\s+|\bconsole_command\s+|\bplayer_command(?:_as_op)?\s+|\bsudo\s+\S+\s+|["'`{;|\n]+/i)
    .map((p) => p.trim().replace(/^\/+/, "").replace(/^[\w.-]+:(?=[a-z])/i, ""))
    .filter(Boolean);
}

/** Stops the server in some form: that goes through the power tool, so the panel knows it was on purpose. */
export const stopsServer = (command: string) => commandParts(command).some((p) => /^(stop|restart|shutdown)(\s|$)|^end$/i.test(p));

const RISKY_COMMANDS = [
  /^(op|deop)(\s|$)/i,
  /^(temp|ip)?-?ban(-?ip)?(\s|$)/i,
  /^whitelist\s+(on|off|remove)\b/i,
  /^(mv|multiverse)\w*\b.*\b(delete|remove|regen)\b|^mv(delete|remove|regen)\b/i, // a whole world
  /^(kill|clear)\s+@a/i,
  /^kill\s+@e(?!\[[^\]]*type=(?!!))/i, // everything alive, players too
  /^(lp|luckperms|perms?|pex|permissions?)\b.*(\*|\bparent\b|\bpromote\b)/i, // every permission, or another rank
];

/** Whether a console command needs the owner's yes. */
export const riskyCommand = (command: string) => commandParts(command).some((p) => RISKY_COMMANDS.some((r) => r.test(p)));

/** Files that say who has power on the server. */
const POWER_FILE = /(^|\/)(ops|whitelist|banned-players|banned-ips)\.json$|(^|\/)permissions\.ya?ml$|^plugins\/luckperms\//i;
/** Files that run commands. */
const SCRIPT_FILE = /\.(sk|mcfunction|js|zs)$|(^|\/)commands\.ya?ml$/i;
const RISKY_LINE = /(^|[\s"'/:])(de)?op\s+[\w{%@]|\bset\b.*\bop\b.*\btrue\b|\b(ip-?)?ban\s+[\w{%@]|\bkill\s+@[ae]|^[\s"'-]*\/?(stop|restart)["']?\s*$|\bshut\s?down\b|\bconsole\s+(execute|command)|\bexecute\s+console\b|\blp\s+\w+\s+\S+\s+(permission\s+set\s+["']?\*|parent)/i;

/**
 * Why writing `added` (the new text) to a file needs the owner's yes: the line
 * that gives power or runs something dangerous, or "" when the file itself is
 * enough. Null when it doesn't.
 */
export function riskyWrite(path: string, added: string): string | null {
  if (POWER_FILE.test(path)) return "";
  if (!SCRIPT_FILE.test(path)) return null;
  const line = added.split("\n").find((l) => !/^\s*#/.test(l) && RISKY_LINE.test(l));
  return line === undefined ? null : line.trim().slice(0, 200);
}
