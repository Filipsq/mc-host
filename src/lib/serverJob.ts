import "server-only";
import { after } from "next/server";
import type { Server } from "@prisma/client";
import * as agent from "./agent";
import { backupsFor } from "./addons";
import { backupMinutes, jobProgress, type JobStep } from "./jobProgress";

// Long changes to a server (a backup, then its files, then a new container) run
// here after the panel's click has been answered, one at a time per server. The
// panel shows a window with the steps and a percentage (JobProvider.tsx) and
// stays quick: a server action that takes minutes holds every other click.
// Kept in memory: a restart of the site ends the change, and applyToHost's mark
// has the server's next start finish it.

export type JobKind = "type" | "pack" | "version" | "loader" | "undo" | "minigames" | "reset" | "trim" | "world" | "settings" | "backup" | "restore" | "copy";
export type JobError = "backup" | "backupOnly" | "restore" | "copy" | "copyDisk" | "unfinished" | "failed" | "curseforge" | "oldMachine";

type Job = {
  kind: JobKind;
  steps: JobStep[];
  step: number;
  stepAt: number;
  background: boolean;
  source: string; // whose files it handles
  diskMb?: number;
  expectedBytes?: number; // what the backup should come to
  finished?: Promise<JobError | undefined>; // once it runs, settles when it's done
  ended?: boolean;
  url?: string;
  error?: JobError;
};

/** What the panel's window gets (api/servers/[id]/job). */
export type JobView = {
  kind: JobKind;
  steps: JobStep[];
  step: number;
  background: boolean;
  percent: number;
  minutesLeft?: number;
  ended: boolean;
  url?: string;
  error?: JobError;
};

/** Ends a change with an error its window can explain. */
export class JobFailed extends Error {
  constructor(readonly code: JobError) {
    super(code);
  }
}

// On globalThis: Next bundles pages, actions and routes apart, and they must share it.
const store = globalThis as unknown as { serverJobs?: Map<string, Job> };
const jobs = (store.serverJobs ??= new Map());

/** The change running on the server now, if any. */
export function runningJob(id: string) {
  const job = jobs.get(id);
  return job && !job.ended ? job : null;
}

/** Whether a change that nothing may interrupt runs on the server (a plain backup may be worked beside). */
export const jobBlocks = (id: string) => runningJob(id)?.background === false;

/** Whether to back up first: the plan has backups and the owner didn't choose to skip it ("off"). */
export const wantsBackup = (server: Pick<Server, "plan" | "addons">, choice: unknown) => backupsFor(server) > 0 && choice !== "off" && choice !== false;

type Options = {
  /** A backup goes first; if it can't be made the change stops there, with nothing changed. */
  backup?: boolean;
  steps: JobStep[];
  /** The panel stays usable meanwhile: the window can be hidden. */
  background?: boolean;
  /** The server whose files the backup and restore steps handle, when it's another one (src/lib/testCopy.ts). */
  source?: string;
  /** Runs it before answering instead, for the AI assistant, which goes on once it's done. */
  now?: boolean;
};

/**
 * Starts a change once the current request is answered. `work` moves the window
 * to a step with `next` and returns the page to open when it's done, if any. If
 * a change already runs on the server this one doesn't start, and its window
 * shows the running one; a plain backup it waits for. Returns the error, known
 * only with `now`.
 */
export async function startJob(
  id: string,
  kind: JobKind,
  { backup = false, steps, background = false, source = id, now = false }: Options,
  work: (next: (step: JobStep) => void) => Promise<string | void>,
): Promise<JobError | undefined> {
  const before = runningJob(id);
  if (before && !before.background) return now ? "failed" : undefined;
  const job: Job = { kind, steps: backup ? ["backup", ...steps] : steps, step: 0, stepAt: Date.now(), background, source };
  jobs.set(id, job);
  const next = (step: JobStep) => {
    job.step = Math.max(job.step, job.steps.indexOf(step));
    job.stepAt = Date.now();
  };
  const perform = async () => {
    try {
      await before?.finished;
      job.stepAt = Date.now();
      if (job.steps[0] === "backup" || job.steps[0] === "restore") await measure(source, job);
      if (backup) {
        await agent.createBackup(id).catch((err) => {
          console.error(`backup before a change (${kind}) failed`, id, err);
          throw new JobFailed("backup");
        });
        next(steps[0]);
      }
      job.url = (await work(next)) ?? undefined;
    } catch (err) {
      if (!(err instanceof JobFailed)) console.error(`server change (${kind}) failed`, id, err);
      // The rebuild is last and marked as pending (applyToHost), so the next start finishes it.
      job.error = err instanceof JobFailed ? err.code : job.steps[job.step] === "rebuild" ? "unfinished" : "failed";
    } finally {
      job.ended = true;
    }
    return job.error;
  };
  const run = () => (job.finished = perform());
  if (now) return run();
  after(() => run());
}

async function measure(id: string, job: Job) {
  const [state, list] = await Promise.all([agent.getServerState(id).catch(() => null), agent.listBackups(id).catch(() => null)]);
  job.diskMb = state?.diskMb;
  // The last backup's size tells best what the next one comes to; worlds and jars hardly shrink.
  job.expectedBytes = list?.backups[0]?.size ?? (state?.diskMb ? state.diskMb * 1024 * 1024 * 0.9 : undefined);
}

/** The server's running or last change as its window shows it. */
export async function jobView(id: string): Promise<JobView | null> {
  const job = jobs.get(id);
  if (!job) return null;
  const { kind, steps, step, background, url, error, ended = false } = job;
  const view = { kind, steps, step, background, url, error, ended };
  if (ended) return { ...view, percent: 100 };
  const making = steps[step] === "backup" && job.expectedBytes ? (await agent.listBackups(job.source).catch(() => null))?.making : undefined;
  return {
    ...view,
    ...jobProgress({
      steps,
      step,
      stepSeconds: (Date.now() - job.stepAt) / 1000,
      diskMb: job.diskMb,
      written: making && job.expectedBytes ? { bytes: making, of: job.expectedBytes } : undefined,
    }),
  };
}

/** What the question before a change says: whether a backup can be made, about how long it takes, and whether it takes the only one's place. */
export async function backupOffer(server: Server): Promise<{ backup: boolean; minutes?: number; replaces?: boolean }> {
  if (backupsFor(server) <= 0) return { backup: false };
  const keep = backupsFor(server);
  const [state, list] = await Promise.all([
    agent.getServerState(server.id).catch(() => null),
    keep === 1 ? agent.listBackups(server.id).catch(() => null) : null,
  ]);
  const diskMb = state?.diskMb;
  return { backup: true, replaces: !!list?.backups.length, ...(diskMb !== undefined && { minutes: backupMinutes(diskMb) }) };
}
