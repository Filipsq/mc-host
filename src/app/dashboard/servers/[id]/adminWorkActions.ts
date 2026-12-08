"use server";

import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { getServerAccess } from "@/lib/access";
import { ADMIN_WORK_TTL_MS } from "@/lib/adminWork";

/**
 * An admin starts or keeps working on someone's server (`on`), or is done.
 * Only admins: on their own server there's nobody to ask to wait.
 */
export async function setAdminWorkAction(id: string, on: boolean): Promise<{ ok: boolean }> {
  const userId = (await getSession())?.user?.id;
  const access = userId ? await getServerAccess(id, userId) : null;
  if (!access || access.role !== "admin") return { ok: false };
  await db.server.update({
    where: { id: access.server.id },
    data: { adminWorkUntil: on ? new Date(Date.now() + ADMIN_WORK_TTL_MS) : null },
  });
  return { ok: true };
}

