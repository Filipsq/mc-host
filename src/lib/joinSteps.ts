import type { Server } from "@prisma/client";
import { format, type Messages } from "@/i18n/messages";
import { LOADER_NAMES, isModLoader } from "./modpacks";

type Join = {
  server: Pick<Server, "name" | "edition" | "kind" | "modpackTitle" | "modpack" | "modpackVersion" | "serverPassword">;
  version: string; // the Minecraft version it runs, as players see it
  address: { host: string; port: number | null };
  bedrock: { host: string; port: number | null } | null; // for phones and consoles on a crossplay server
  t: Messages["joinHelp"];
};

/** How to get on the server, step by step, and the same as a message to send friends. */
export function joinHelp({ server, version, address, bedrock, t }: Join) {
  const vars = {
    server: server.name,
    version,
    loader: LOADER_NAMES[server.kind] ?? "",
    pack: [server.modpackTitle ?? server.modpack, server.modpackVersion].filter(Boolean).join(" "),
    host: address.host,
    port: address.port ?? "",
    address: address.port ? `${address.host}:${address.port}` : address.host,
  };
  const java = server.kind === "modpack" ? t.javaPack : isModLoader(server.kind) ? t.javaMods : t.java;
  const list = {
    JAVA: [java, ...t.javaRest],
    BEDROCK: t.bedrock,
    TERRARIA: server.kind === "tmodloader" ? [t.tmod, ...t.terraria.slice(1)] : t.terraria,
    VALHEIM: t.valheim,
    HYTALE: t.hytale,
  }[server.edition];
  const steps = list.map((s) => format(s, vars));
  if (server.serverPassword) steps.push(format(t.password, { password: server.serverPassword }));
  const phones = bedrock ? format(t.phones, { host: bedrock.host, port: bedrock.port ?? "" }) : null;
  const message = [format(t.invite, vars), ...steps.map((s, i) => `${i + 1}. ${s}`), ...(phones ? [phones] : [])].join("\n");
  return { steps, phones, message };
}
