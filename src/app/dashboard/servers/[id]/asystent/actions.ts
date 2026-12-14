"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { db } from "@/lib/db";
import { getPreferences } from "@/i18n/server";
import { ASK_MAX, runAssistant, type AssistantReply } from "./run";

/** The owner's request to the assistant (typed or said). */
export async function askAssistantAction(id: string, ask: string): Promise<AssistantReply> {
  const session = await getSession();
  if (!session?.user?.id) return { error: "failed" };
  const server = await getServerFor(id, session.user.id, "owner");
  const text = ask.trim().slice(0, ASK_MAX);
  if (!server || !text) return { error: "failed" };
  const { locale } = await getPreferences();
  const reply = await runAssistant(server, session.user.id, text, locale);
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return reply;
}

/**
 * A server made with "Utwórz z AI": the assistant builds it from the description,
 * once (Server.aiTask is cleared first, so a second tab or a reload doesn't run it again).
 */
export async function startAiTaskAction(id: string): Promise<AssistantReply> {
  const session = await getSession();
  if (!session?.user?.id) return { error: "failed" };
  const server = await getServerFor(id, session.user.id, "owner");
  const task = server?.aiTask?.trim().slice(0, ASK_MAX);
  if (!server || !task) return { error: "failed" };
  const claimed = await db.server.updateMany({ where: { id: server.id, aiTask: server.aiTask }, data: { aiTask: null } });
  if (!claimed.count) return { error: "busy" };
  const { locale } = await getPreferences();
  const reply = await runAssistant(server, session.user.id, task, locale, true);
  // Not done (e.g. another request was running): kept for the next visit.
  if ("error" in reply && reply.error !== "failed") await db.server.updateMany({ where: { id: server.id, aiTask: null }, data: { aiTask: server.aiTask } });
  revalidatePath(`/dashboard/servers/${id}`, "layout");
  return reply;
}

/** Clears the chat (not the budget or days). */
export async function clearAssistantAction(id: string) {
  const session = await getSession();
  if (!session?.user?.id) return;
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server) return;
  await db.aiMessage.deleteMany({ where: { serverId: server.id } });
  revalidatePath(`/dashboard/servers/${id}/asystent`);
}
