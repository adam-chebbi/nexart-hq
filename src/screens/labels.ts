// Labels kept in data tables, translated where shown. No React or store here,
// so the translation check can read them.
import type { AgentState } from "../store";
import type { PersonKind, TaskStatus } from "../domain/types";
import type { Tone } from "../design/kit";

/** One colour per state everywhere; sunrise only for "needs you" (PRD 9.4). */
export const STATE_TONE: Record<AgentState, Tone> = { working: "info", waiting: "accent", blocked: "error", done: "success", resting: "neutral", paused: "neutral" };

export const STATE_LABEL: Record<AgentState, string> = {
  working: "Working",
  waiting: "Waiting for you",
  blocked: "Blocked",
  done: "Done",
  resting: "Resting",
  paused: "Paused",
};

/** PRD S4: three levels. Only "text" installs today; the others always ask and run sandboxed. */
export const LEVEL: Record<string, { name: string; help: string; tone: "success" | "warning" | "error" }> = {
  text: { name: "Text only", help: "Instructions the floor reads. It cannot run anything. Safe by default.", tone: "success" },
  tools: { name: "Uses tools", help: "May ask to use connected tools. Every use that changes something waits for you.", tone: "warning" },
  code: { name: "Runs code", help: "Runs code in a sandbox with no network, and always asks first.", tone: "error" },
};

export const COLUMNS: { id: TaskStatus; label: string }[] = [
  { id: "todo", label: "To do" },
  { id: "doing", label: "Doing" },
  { id: "done", label: "Done" },
];

export const KINDS: { id: PersonKind; label: string }[] = [
  { id: "teammate", label: "Teammates" },
  { id: "client", label: "Clients" },
  { id: "supplier", label: "Suppliers" },
  { id: "other", label: "Others" },
];
