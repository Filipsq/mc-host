import "server-only";
import { messages } from "@/i18n/messages";
import { newYearOn } from "./seasonal";
import { hit, isLimited, unhit } from "./rateLimit";
import { db } from "./db";

const presets = Object.values(messages).flatMap(m => m.newYear.options);
export const wishFilters = {
  all: {},
  custom: { text: { notIn: presets } },
  preset: { text: { in: presets } },
  favorite: { favorite: true },
  stream: { onStream: true, favorite: true },
};

export async function collectWish(text: string, nick: string, onStream: boolean, ip: string) {
  if (!newYearOn()) return "closed";
  if (typeof text !== "string" || typeof nick !== "string" || typeof onStream !== "boolean") return "invalid";
  text = text.trim();
  nick = nick.trim();
  if (!text || text.length > 100 || /[\p{Cc}\p{Cf}]/u.test(text.replace(/\u200d/g, "")) ||
      !/^[\p{L}\d_-]{0,16}$/u.test(nick)) return "invalid";
  const key = "ny-wish:" + ip;
  if (isLimited(key, 5, 60000)) return "limit";
  hit(key);
  try {
    await db.newYearWish.create({ data: { text, nick: nick || null, onStream } });
    return "ok";
  } catch {
    unhit(key);
    return "fail";
  }
}
