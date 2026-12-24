import "server-only";

// What the AI assistant is doing on each server right now. A bigger job (a
// lobby, a restart to wait out) takes minutes, so it runs after the click is
// answered and the chat asks how it's going (api/servers/[id]/assistant).
// Kept in memory: a restart of the site ends the work; what was done stays.

export type AssistantError = "disabled" | "notPaid" | "busy" | "failed";

type Work = { steps: string[]; startedAt: number; stop: boolean; ended: boolean; replyId?: string };

// On globalThis: Next bundles pages, actions and routes apart, and they must share it.
const store = globalThis as unknown as { assistantWork?: Map<string, Work> };
const works = (store.assistantWork ??= new Map());

/** Takes the server for one request at a time; null while an earlier one still runs. */
export function beginWork(serverId: string): Work | null {
  const before = works.get(serverId);
  if (before && !before.ended) return null;
  const work: Work = { steps: [], startedAt: Date.now(), stop: false, ended: false };
  works.set(serverId, work);
  return work;
}

export const currentWork = (serverId: string) => works.get(serverId) ?? null;

export const isWorking = (serverId: string) => works.get(serverId)?.ended === false;

/** The owner pressed Stop: the work ends after the step it's on. */
export function stopWork(serverId: string) {
  const work = works.get(serverId);
  if (work && !work.ended) work.stop = true;
}
