// Reports and milestones (PRD 15): built only from the company's own records,
// with no AI and nothing invented. A quiet day says so.

import { spec } from "./departments";
import type { CompanyEvent, Snapshot } from "./types";

const HOUR = 3600e3;
const DAY = 24 * HOUR;

export interface Summary {
  approved: number;
  rejected: number;
  drafted: number;
  published: number;
  aiCalls: number;
  tokens: number;
  waiting: number;
  /** Floor name → approved count. */
  byFloor: [string, number][];
}

/** What happened between two moments, counted from the event log. */
export function summarize(s: Snapshot, since: number, until = Date.now()): Summary {
  const ev = s.events.filter((e) => e.at >= since && e.at <= until);
  const count = (k: CompanyEvent["kind"]) => ev.filter((e) => e.kind === k).length;
  const floors = new Map<string, number>();
  for (const e of ev) if (e.kind === "approval_approved" && e.departmentId) floors.set(spec(e.departmentId).name, (floors.get(spec(e.departmentId).name) ?? 0) + 1);
  const tokens = ev
    .filter((e) => e.kind === "ai_call")
    .reduce((n, e) => n + Number(e.summary.match(/(\d+) tokens/)?.[1] ?? 0), 0);
  return {
    approved: count("approval_approved"),
    rejected: count("approval_rejected"),
    drafted: count("approval_requested"),
    published: count("post_published"),
    aiCalls: count("ai_call"),
    tokens,
    waiting: s.state.approvals.filter((a) => a.status === "waiting").length,
    byFloor: [...floors.entries()].sort((a, b) => b[1] - a[1]),
  };
}

export const quiet = (x: Summary) => !x.approved && !x.rejected && !x.drafted && !x.published && !x.aiCalls;

/** Start of the local day for a moment. */
export function dayStart(at = Date.now()): number {
  const d = new Date(at);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** A report the CEO floor files as a draft (PRD 15: evening report, weekly report). */
export function reportMarkdown(s: Snapshot, kind: "day" | "week", now = Date.now()): { title: string; content: string } {
  const since = kind === "day" ? dayStart(now) : now - 7 * DAY;
  const x = summarize(s, since, now);
  const date = new Date(now).toISOString().slice(0, 10);
  const title = kind === "day" ? `Evening report ${date}` : `Weekly report to ${date}`;
  const open = s.state.approvals.filter((a) => a.status === "waiting");
  const content = [
    `## ${kind === "day" ? "Today" : "The last 7 days"}`,
    quiet(x) ? "- A quiet period: nothing was prepared or decided." : "",
    x.drafted ? `- ${x.drafted} drafts prepared` : "",
    x.approved ? `- ${x.approved} approved by you` : "",
    x.rejected ? `- ${x.rejected} rejected` : "",
    x.published ? `- ${x.published} posts published` : "",
    x.aiCalls ? `- ${x.aiCalls} AI requests, about ${x.tokens.toLocaleString("en")} tokens` : "",
    "",
    ...(x.byFloor.length ? ["## By floor", ...x.byFloor.map(([f, n]) => `- ${f}: ${n} approved`), ""] : []),
    "## Waiting for you",
    ...(open.length ? open.slice(0, 10).map((a) => `- ${a.title} (${spec(a.departmentId).name})`) : ["- Nothing."]),
    "",
    "_Counted from the company's activity log. Nothing here is estimated._",
  ]
    .filter((l, i, all) => l !== "" || all[i - 1] !== "")
    .join("\n");
  return { title, content };
}

export interface Milestone {
  id: string;
  /** English, translated where shown. */
  label: string;
  at: number;
}

/** Real firsts only, each with the moment it happened (PRD 15). */
export function milestones(s: Snapshot): Milestone[] {
  const out: Milestone[] = [];
  const opened = s.events.find((e) => e.kind === "company_opened")?.at ?? Math.min(...s.state.approvals.map((a) => a.createdAt), Date.now());
  out.push({ id: "open", label: "The company opened", at: opened });
  const approved = s.state.approvals.filter((a) => a.status === "approved" && a.decidedAt).sort((a, b) => a.decidedAt! - b.decidedAt!);
  if (approved[0]) out.push({ id: "first-work", label: "First approved work", at: approved[0].decidedAt! });
  if (approved[9]) out.push({ id: "ten-work", label: "10 pieces of approved work", at: approved[9].decidedAt! });
  if (approved[49]) out.push({ id: "fifty-work", label: "50 pieces of approved work", at: approved[49].decidedAt! });
  const firstAi = s.state.approvals.filter((a) => a.source).sort((a, b) => a.createdAt - b.createdAt)[0];
  if (firstAi) out.push({ id: "first-ai", label: "First draft prepared with AI", at: firstAi.createdAt });
  const post = s.events.find((e) => e.kind === "post_published");
  if (post) out.push({ id: "first-post", label: "First post published", at: post.at });
  const lead = s.events.find((e) => e.kind === "leads_saved");
  if (lead) out.push({ id: "first-lead", label: "First potential client saved", at: lead.at });
  const paid = (s.state.docs ?? []).filter((d) => d.kind === "invoice" && d.status === "paid").sort((a, b) => a.statusAt - b.statusAt)[0];
  if (paid) out.push({ id: "first-paid", label: "First invoice paid", at: paid.statusAt });
  if (Date.now() - opened > 7 * DAY) out.push({ id: "week", label: "One week open", at: opened + 7 * DAY });
  if (Date.now() - opened > 30 * DAY) out.push({ id: "month", label: "One month open", at: opened + 30 * DAY });
  return out.sort((a, b) => a.at - b.at);
}

export const MILESTONE_TEXTS = [
  "The company opened",
  "First approved work",
  "10 pieces of approved work",
  "50 pieces of approved work",
  "First draft prepared with AI",
  "First post published",
  "First potential client saved",
  "First invoice paid",
  "One week open",
  "One month open",
] as const;

/** PRD N12: the check-in due now, at 7 and 30 days, unless already answered. */
export function checkinDue(s: Snapshot, now = Date.now()): 7 | 30 | null {
  const opened = milestones(s)[0]?.at ?? now;
  const age = now - opened;
  const done = (n: number) => (s.memory?.ceo ?? []).some((l) => l.startsWith(`Check-in day ${n}`));
  if (age > 30 * DAY && !done(30)) return 30;
  if (age > 7 * DAY && age < 30 * DAY && !done(7)) return 7;
  return null;
}

/** Away long enough that a "while you were away" note helps. */
export const AWAY_MS = 4 * HOUR;
