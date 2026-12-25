// PRD D4: a request that was running when the app closed is kept, step by
// step, so it can be resumed instead of lost. Kept in this computer's browser
// storage, per company; nothing half-made is put on the Approvals desk.
import type { ChatReply } from "../backend";
import type { DepartmentId } from "./types";

export type StepRole = "work" | "view" | "memo" | "plan" | "summary";

export interface Step {
  dept: DepartmentId;
  skill: string | null;
  skillId: string | null;
  /** The AI's answer; null when the floor used a template (PRD A6, A7). */
  reply: ChatReply | null;
  text: string;
  /** Connected tools the floor used, in order. */
  used: string[];
  /** A tool call put on the Approvals desk instead of running. */
  waiting: string | null;
  /** The reviewer's note (PRD D7): "OK" or a few points. */
  review: string | null;
  role: StepRole;
  /** Why a template was used instead of the AI. */
  fallback: string | null;
}

/** One planned call: which floor, in which role, and for a split, its part. */
export interface Job {
  dept: DepartmentId;
  role: StepRole;
  part?: string;
}

export interface SavedJob {
  v: 1;
  text: string;
  mode: "work" | "board";
  split: boolean;
  review: boolean;
  /** Token limit for this request (PRD K2), or null. */
  cap: number | null;
  jobs: Job[];
  done: Step[];
  finished: boolean;
  at: number;
}

const key = (company: string) => `nexart-hq:job:${company}`;

export function saveJob(company: string, job: SavedJob): void {
  try {
    localStorage.setItem(key(company), JSON.stringify(job));
  } catch {
    // Storage can be full or blocked; the request still runs, it just cannot be resumed.
  }
}

export function loadJob(company: string): SavedJob | null {
  try {
    const raw = localStorage.getItem(key(company));
    if (!raw) return null;
    const job = JSON.parse(raw) as SavedJob;
    if (job?.v !== 1 || !job.text || !Array.isArray(job.jobs) || !Array.isArray(job.done)) return null;
    return job;
  } catch {
    return null;
  }
}

export function clearJob(company: string): void {
  try {
    localStorage.removeItem(key(company));
  } catch {
    // Nothing to clear.
  }
}

/** The calls still to make: everything after the steps already done. */
export function remaining(job: SavedJob): Job[] {
  return job.jobs.slice(job.done.length);
}

/** Tokens a request has spent so far, for its limit. Saved copies cost nothing. */
export function spent(steps: Step[]): number {
  return steps.reduce((n, s) => n + (s.reply && !s.reply.cached ? (s.reply.inputTokens ?? 0) + (s.reply.outputTokens ?? 0) : 0), 0);
}
