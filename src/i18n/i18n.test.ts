/// <reference types="node" />
import { fileURLToPath } from "node:url";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CATEGORIES, COUNTRIES } from "../domain/clients";
import { NETWORKS } from "../domain/social";
import { DEPARTMENTS, TRUST_HELP, TRUST_NAMES } from "../domain/departments";
import { CONTEXT_TEXTS } from "../domain/prompts";
import { MILESTONE_TEXTS } from "../domain/report";
import { SIZES } from "../domain/media";
import { COLUMNS, KINDS, LEVEL, STATE_LABEL } from "../screens/labels";
import { ADAPTIVE, PACKS, STAGES, TEAMS, TIME_EATERS, adaptiveQuestions, emptyProfile } from "../domain/onboarding";
import { LEVELS } from "../screens/Usage";
import { NAV, PLACES } from "../screens/nav";
import { DO_TEXTS } from "../domain/doNow";
import { SHORTCUTS } from "../screens/shortcuts";
import { CHOICES } from "../screens/QuickAiSetup";
import { ACTION_LABEL, STATUS_LABEL } from "../screens/Money";
import { WARNING_TEXTS } from "../domain/finance";
import { PRESETS } from "../domain/mail";
import { MODE_LABEL, TOOL_PRESETS } from "../domain/tools";
import { COST_LABEL, PROVIDERS } from "../domain/providers";
import { ar } from "./ar";
import { fr } from "./fr";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !f.endsWith(".test.ts") ? [p] : [];
  });
}

/** Every literal passed to t() or tn() in the interface. */
export function keys(): string[] {
  const found = new Set<string>();
  for (const f of files(fileURLToPath(new URL("..", import.meta.url)))) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    for (const m of text.matchAll(/\btn\(\s*[^,]+,\s*"((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)"/g)) {
      found.add(JSON.parse(`"${m[1]}"`));
      found.add(JSON.parse(`"${m[2]}"`));
    }
  }
  // Strings kept in data tables and translated when shown.
  for (const c of CATEGORIES) found.add(c.label);
  for (const c of COUNTRIES) {
    found.add(c.name);
    found.add(c.rule);
  }
  for (const n of NETWORKS) if (n.why) found.add(n.why);
  for (const d of Object.values(DEPARTMENTS)) [d.name, d.short, d.lead, d.mission, d.needsApproval].forEach((x) => found.add(x));
  for (const p of Object.values(PACKS)) [p.label, p.describe].forEach((x) => found.add(x));
  for (const c of [...STAGES, ...TEAMS, ...TIME_EATERS]) found.add(c.label);
  const extra = adaptiveQuestions({ ...emptyProfile(), stage: "idea", team: "2-5" });
  for (const q of [...Object.values(ADAPTIVE).flat(), ...extra]) [q.question, q.why, ...q.choices].forEach((x) => found.add(x));
  for (const l of LEVELS) [l.name, l.text].forEach((x) => found.add(x));
  for (const n of [...NAV, ...PLACES]) found.add(n.label);
  for (const x of DO_TEXTS) found.add(x);
  for (const x of [...Object.values(TRUST_NAMES), ...Object.values(TRUST_HELP), ...CONTEXT_TEXTS, ...MILESTONE_TEXTS, ...Object.values(STATE_LABEL)]) found.add(x);
  for (const x of [...SIZES, ...COLUMNS, ...KINDS]) found.add(x.label);
  for (const l of Object.values(LEVEL)) [l.name, l.help].forEach((x) => found.add(x));
  for (const g of SHORTCUTS) {
    found.add(g.group);
    for (const [, what] of g.keys) found.add(what);
  }
  for (const c of Object.values(COST_LABEL)) found.add(c);
  for (const p of PROVIDERS) [p.name, p.blurb, p.keyHint, p.note].forEach((x) => x && found.add(x));
  found.add("This works in the desktop app.");
  for (const c of CHOICES) [c.free, ...c.steps].forEach((x) => found.add(x));
  for (const x of [...Object.values(STATUS_LABEL), ...Object.values(ACTION_LABEL), ...WARNING_TEXTS, ...PRESETS.flatMap((p) => [p.name, ...p.steps]), ...Object.values(MODE_LABEL), ...TOOL_PRESETS.flatMap((p) => [p.name, p.description])]) found.add(x);
  return [...found].sort();
}

describe("French interface", () => {
  it("has a French entry for every interface string", () => {
    const missing = keys().filter((k) => !(k in fr));
    expect(missing).toEqual([]);
  });

  it("keeps every {placeholder} in the translation", () => {
    for (const [en, tr] of Object.entries(fr)) {
      const want = (en.match(/\{\w+\}/g) ?? []).sort().join();
      const got = (tr.match(/\{\w+\}/g) ?? []).sort().join();
      expect(got, en).toBe(want);
    }
  });
});

describe("Arabic interface (beta)", () => {
  it("translates only real interface strings, keeping every {placeholder}", () => {
    const all = new Set(keys());
    for (const [en, tr] of Object.entries(ar)) {
      expect(all.has(en), `not an interface string: ${en}`).toBe(true);
      const want = (en.match(/\{\w+\}/g) ?? []).sort().join();
      const got = (tr.match(/\{\w+\}/g) ?? []).sort().join();
      expect(got, en).toBe(want);
    }
  });

  it("covers the main screens: menu, places, floors and agent states", () => {
    const core = [...NAV, ...PLACES].map((n) => n.label).concat(Object.values(STATE_LABEL), ...Object.values(DEPARTMENTS).map((d) => [d.name, d.lead]));
    expect(core.filter((k) => !(k in ar))).toEqual([]);
    const done = keys().filter((k) => k in ar).length;
    console.info(`Arabic: ${done} of ${keys().length} interface strings translated.`);
  });
});
