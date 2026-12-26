import "server-only";

// What the AI assistant is doing on each server right now. A bigger job (a
// lobby, a restart to wait out) takes minutes, so it runs after the click is
// answered and the chat asks how it's going (api/servers/[id]/assistant).
// Kept in memory: a restart of the site ends the work; what was done stays.

export type AssistantError = "disabled" | "notPaid" | "busy" | "failed";

/** What the owner is asked before a risky step, and how it's answered; null: nobody did in time. */
type Consent = { id: string; text: string; detail?: string; answer: (yes: boolean | null) => void };

type Work = { steps: string[]; startedAt: number; stop: boolean; abort: AbortController; ended: boolean; consent?: Consent; waitedMs: number; replyId?: string };

// On globalThis: Next bundles pages, actions and routes apart, and they must share it.
const store = globalThis as unknown as { assistantWork?: Map<string, Work> };
const works = (store.assistantWork ??= new Map());

/** Takes the server for one request at a time; null while an earlier one still runs. */
export function beginWork(serverId: string): Work | null {
  const before = works.get(serverId);
  if (before && !before.ended) return null;
  const work: Work = { steps: [], startedAt: Date.now(), stop: false, abort: new AbortController(), ended: false, waitedMs: 0 };
  works.set(serverId, work);
  return work;
}

export const currentWork = (serverId: string) => works.get(serverId) ?? null;

export const isWorking = (serverId: string) => works.get(serverId)?.ended === false;

/** The owner pressed Stop: an answer being written is cut off, a tool finishes its step, and the work ends. */
export function stopWork(serverId: string) {
  const work = works.get(serverId);
  if (!work || work.ended) return;
  work.stop = true;
  work.abort.abort();
}

/** How long the assistant waits for the owner to allow a step. */
const CONSENT_MS = 10 * 60_000;

/**
 * Shows the owner a step in the chat and waits for "Pozwól" or "Odrzuć": true,
 * false, or null when they didn't answer in time or stopped the assistant.
 */
export function askConsent(work: Work, text: string, detail?: string): Promise<boolean | null> {
  if (work.stop) return Promise.resolve(null);
  const from = Date.now();
  return new Promise((resolve) => {
    const answer = (yes: boolean | null) => {
      if (work.consent !== consent) return;
      work.consent = undefined;
      clearTimeout(timer);
      work.abort.signal.removeEventListener("abort", stopped);
      work.waitedMs += Date.now() - from;
      resolve(yes);
    };
    const stopped = () => answer(null);
    const timer = setTimeout(stopped, CONSENT_MS);
    const consent: Consent = { id: crypto.randomUUID(), text, detail, answer };
    work.consent = consent;
    work.abort.signal.addEventListener("abort", stopped);
  });
}

/** The owner's click on one question; an old or answered one does nothing. */
export function answerConsent(serverId: string, consentId: string, yes: boolean) {
  const consent = works.get(serverId)?.consent;
  if (consent?.id === consentId) consent.answer(yes);
}
