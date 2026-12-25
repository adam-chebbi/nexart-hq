// The token test (PRD K9). Runs in CI and before every release. When a change
// raises tokens on purpose, run `pnpm bench:update` and explain why in the
// commit; bench/tokens.json then shows the new numbers in the diff.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import catalogFile from "../../skills/catalog.json";
import tasksFile from "../../bench/tasks.json";
import { benchProblems, benchPrompt, benchTotals, type BenchTask, type BenchTotals } from "./bench";
import type { CatalogSkill } from "./types";

const catalog = (catalogFile as { skills: CatalogSkill[] }).skills;
const tasks = (tasksFile as { tasks: BenchTask[] }).tasks;
const bodies = Object.fromEntries(catalog.map((k) => [k.id, readFileSync(new URL(`../../skills/${k.id}/SKILL.md`, import.meta.url), "utf8")]));
const RECORD = new URL("../../bench/tokens.json", import.meta.url);

describe("founder tasks", () => {
  it("has 100 tasks with unique ids", () => {
    expect(tasks).toHaveLength(100);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(100);
    for (const t of tasks) {
      expect(t.must.length, t.id).toBeGreaterThan(0);
      if (t.skill) expect(catalog.some((k) => k.id === t.skill && k.department === t.floor), t.id).toBe(true);
    }
  });

  it("never sends more with the saver than without it, beyond the one-line skill list", () => {
    // A floor with one skill that matches sends that skill in full plus its
    // one-line list (about 60 tokens). The list stays so the start of the
    // prompt never changes and providers can reuse it.
    for (const t of tasks) {
      const p = benchPrompt(t, catalog, bodies);
      expect(p.saver.tokens, t.id).toBeLessThanOrEqual(p.baseline.tokens + 60);
    }
    const all = benchTotals(tasks, catalog, bodies);
    expect(all.saverTokens).toBeLessThan(all.baselineTokens);
  });

  it("stays within 10% of the recorded tokens, with routing no worse", () => {
    const now = benchTotals(tasks, catalog, bodies);
    if (!existsSync(RECORD) && process.env.CI) throw new Error("bench/tokens.json is missing. Run pnpm bench:update and commit it.");
    if (process.env.BENCH_UPDATE || !existsSync(RECORD)) {
      const { perTask, ...rest } = now;
      writeFileSync(RECORD, `${JSON.stringify({ ...rest, perTask }, null, 1)}\n`);
      return;
    }
    const recorded = JSON.parse(readFileSync(RECORD, "utf8")) as BenchTotals;
    expect(benchProblems(now, recorded)).toEqual([]);
  });
});
