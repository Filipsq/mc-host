"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

export async function changeWish(id: string, action: "delete" | "star" | "unstar") {
  await requireAdmin();
  if (typeof id !== "string" || !id) return;
  if (action === "delete") await db.newYearWish.deleteMany({ where: { id } });
  else if (action === "star" || action === "unstar")
    await db.newYearWish.updateMany({ where: { id }, data: { favorite: action === "star" } });
  revalidatePath("/admin/zyczenia");
}
