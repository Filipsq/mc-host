"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin";
import { newDiagKey, removeDiagKey } from "@/lib/diag";

export type DiagKeyState = { key?: string; removed?: boolean; error?: "failed" };

/** A new key for the diagnostics, dropping the old one. Shown once. */
export async function createDiagKeyAction(): Promise<DiagKeyState> {
  await requireAdmin();
  const key = await newDiagKey();
  console.info("admin made a diagnostics key");
  revalidatePath("/admin/claude");
  return { key };
}

/** Claude loses access at once. */
export async function removeDiagKeyAction(): Promise<DiagKeyState> {
  await requireAdmin();
  await removeDiagKey();
  console.info("admin removed the diagnostics key");
  revalidatePath("/admin/claude");
  return { removed: true };
}
