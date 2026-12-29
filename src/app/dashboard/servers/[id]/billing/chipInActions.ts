"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { getOwnedServer } from "@/lib/servers";
import { canChipIn, chipInsOn, newChipInToken } from "@/lib/chipIn";
import { db } from "@/lib/db";

/** Turns the server's "zrzutka" link on, or off: the old link then stops working for good. */
export async function setChipInAction(id: string, on: boolean) {
  const session = await getSession();
  const server = session?.user?.id ? await getOwnedServer(id, session.user.id) : null;
  if (!server) return;
  if (on && (!chipInsOn() || !canChipIn(server))) return;
  if (on !== !!server.chipInToken) {
    await db.server.update({ where: { id: server.id }, data: { chipInToken: on ? newChipInToken() : null } });
  }
  revalidatePath(`/dashboard/servers/${server.id}/billing`);
}
