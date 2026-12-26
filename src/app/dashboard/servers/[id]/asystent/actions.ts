"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { getServerFor } from "@/lib/access";
import { db } from "@/lib/db";
import { getPreferences } from "@/i18n/server";
import type { Brain } from "@/lib/assistant";
import { answerConsent, isWorking, stopWork } from "@/lib/assistantWork";
import { ASK_MAX, startAssistant, type AssistantReply } from "./run";

/** The owner's request to the assistant (typed or said), with the model they picked; one their level lacks isn't used (run.ts). */
export async function askAssistantAction(id: string, ask: string, brain?: Brain): Promise<AssistantReply> {
  const session = await getSession();
  if (!session?.user?.id) return { error: "failed" };
  const server = await getServerFor(id, session.user.id, "owner");
  const text = ask.trim().slice(0, ASK_MAX);
  if (!server || !text) return { error: "failed" };
  const { locale } = await getPreferences();
  return startAssistant(server, session.user.id, text, locale, brain);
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
  const reply = await startAssistant(server, session.user.id, task, locale, undefined, true);
  // Not done (e.g. another request was running): kept for the next visit.
  if ("error" in reply) await db.server.updateMany({ where: { id: server.id, aiTask: null }, data: { aiTask: server.aiTask } });
  return reply;
}

/** The owner's Stop button: the assistant ends after the step it's on. */
export async function stopAssistantAction(id: string) {
  const session = await getSession();
  if (!session?.user?.id) return;
  if (await getServerFor(id, session.user.id, "owner")) stopWork(id);
}

/** The owner's "Pozwól" or "Odrzuć" to a step the assistant asked about. */
export async function answerConsentAction(id: string, consentId: string, yes: boolean) {
  const session = await getSession();
  if (!session?.user?.id) return;
  if (await getServerFor(id, session.user.id, "owner")) answerConsent(id, String(consentId), yes === true);
}

/** Clears the chat (not the budget or days). */
export async function clearAssistantAction(id: string) {
  const session = await getSession();
  if (!session?.user?.id) return;
  const server = await getServerFor(id, session.user.id, "owner");
  if (!server || isWorking(server.id)) return;
  await db.aiMessage.deleteMany({ where: { serverId: server.id } });
  revalidatePath(`/dashboard/servers/${id}/asystent`);
}
