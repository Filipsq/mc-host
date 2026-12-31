"use server";

import { headers } from "next/headers";
import { clientIp } from "@/lib/rateLimit";
import { collectWish } from "@/lib/wishes";

export async function sendWish(text: string, nick: string, onStream: boolean) {
  return collectWish(text, nick, onStream, clientIp(await headers()));
}
