// The founder-task test set (PRD K5, K9). Builds the exact prompts the app
// sends for a task with the Token Saver on, and the prompt it would send
// without it, using the same fixed method as the Usage screen (K4):
// every skill of the floor in full instead of one line each.

import { buildDepartment } from "./departments";
import { companyBrief } from "./starter";
import { emptyProfile } from "./onboarding";
import { estimateTokens, matchSkill, routeAll, systemPrompt } from "./prompts";
import type { CatalogSkill, DepartmentId, Profile } from "./types";

export interface BenchTask {
  id: string;
  /** The floor a person would expect to take it. */
  floor: DepartmentId;
  /** The skill a person would expect to be used, or null. */
  skill: string | null;
  request: string;
  /** Words a good answer contains (used by the quality run). */
  must: string[];
  lang: "en" | "fr";
}

export const BENCH_FLOORS: DepartmentId[] = ["ceo", "finance", "sales", "marketing", "support", "product", "engineering", "operations", "delivery", "legal", "people"];

/** The fixed sample company every task runs in. */
export function benchProfile(lang: "en" | "fr" = "en"): Profile {
  return {
    ...emptyProfile(),
    sentence: "I make and sell hand-poured candles and small home goods, online and to local shops.",
    name: "Lumina Atelier",
    stage: "running",
    team: "solo",
    language: lang,
    currency: "TND",
    pack: "shop-online",
  };
}

export interface BenchPrompt {
  /** The floor the app picked. */
  floor: DepartmentId;
  /** The skill the app picked, or null. */
  skill: string | null;
  saver: { system: string; tokens: number };
  baseline: { system: string; tokens: number };
}

/**
 * The prompts for one task. `bodies` maps a skill id to its SKILL.md text.
 */
export function benchPrompt(task: BenchTask, catalog: CatalogSkill[], bodies: Record<string, string>): BenchPrompt {
  const profile = benchProfile(task.lang);
  const brief = companyBrief(profile, BENCH_FLOORS);
  const floor = routeAll(task.request, BENCH_FLOORS)[0];
  const dept = buildDepartment(floor, profile);
  const skills = catalog.filter((k) => k.department === floor).map((k) => ({ ...k, installedAt: 0 }));
  const match = matchSkill(task.request, skills);
  const active = match ? { title: match.title, body: bodies[match.id] ?? "" } : null;
  const saver = systemPrompt(brief, dept, { skills, active });
  const baseline = [systemPrompt(brief, dept), ...skills.map((k) => bodies[k.id] ?? "")].join("\n\n");
  const req = estimateTokens(task.request);
  return {
    floor,
    skill: match?.id ?? null,
    saver: { system: saver, tokens: estimateTokens(saver) + req },
    baseline: { system: baseline, tokens: estimateTokens(baseline) + req },
  };
}

export interface BenchTotals {
  tasks: number;
  saverTokens: number;
  baselineTokens: number;
  /** Share of tokens the saver avoids, in percent, rounded. */
  savedPercent: number;
  floorRight: number;
  skillRight: number;
  perTask: Record<string, number>;
}

export function benchTotals(tasks: BenchTask[], catalog: CatalogSkill[], bodies: Record<string, string>): BenchTotals {
  const out: BenchTotals = { tasks: tasks.length, saverTokens: 0, baselineTokens: 0, savedPercent: 0, floorRight: 0, skillRight: 0, perTask: {} };
  for (const task of tasks) {
    const p = benchPrompt(task, catalog, bodies);
    out.saverTokens += p.saver.tokens;
    out.baselineTokens += p.baseline.tokens;
    out.perTask[task.id] = p.saver.tokens;
    if (p.floor === task.floor) out.floorRight++;
    if (p.floor === task.floor && p.skill === task.skill) out.skillRight++;
  }
  out.savedPercent = out.baselineTokens ? Math.round((1 - out.saverTokens / out.baselineTokens) * 100) : 0;
  return out;
}

/** What blocks a release (K9): more than 10% more tokens, or worse routing. */
export function benchProblems(now: BenchTotals, recorded: Omit<BenchTotals, "perTask">): string[] {
  const problems: string[] = [];
  if (now.saverTokens > recorded.saverTokens * 1.1) {
    problems.push(`Tokens rose from ${recorded.saverTokens} to ${now.saverTokens} (more than 10%).`);
  }
  if (now.floorRight < recorded.floorRight) problems.push(`Floor routing fell from ${recorded.floorRight} to ${now.floorRight} of ${now.tasks}.`);
  if (now.skillRight < recorded.skillRight) problems.push(`Skill choice fell from ${recorded.skillRight} to ${now.skillRight} of ${now.tasks}.`);
  return problems;
}
