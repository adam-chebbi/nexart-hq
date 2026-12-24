// Custom floors (PRD 10.2) and the names of draft kinds (PRD 14.3).
import { spec } from "./departments";
import type { DepartmentId, FloorSpec } from "./types";

/** Asks the AI for a role, as strict JSON, from the owner's one sentence. */
export const FLOOR_PROMPT = [
  "The owner of a small company describes, in one sentence, a department they need.",
  "Propose that department as JSON only, with no other text:",
  '{"name": "2-3 words", "lead": "the agent\'s job title", "mission": "one sentence", "results": ["4 to 6 typical tasks"], "needsApproval": "what it must always ask before doing"}',
  "Write in the language of the sentence. Never promise results. Keep everything short.",
].join("\n");

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.trim().slice(0, n) : "");

/** Reads the AI's proposal; null when it is not usable. */
export function parseFloor(text: string): FloorSpec | null {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]) as Record<string, unknown>;
    const name = clip(o.name, 40);
    if (!name) return null;
    const results = Array.isArray(o.results) ? o.results.map((r) => clip(r, 80)).filter(Boolean).slice(0, 8) : [];
    return { name, short: name, lead: clip(o.lead, 40) || `${name} agent`, mission: clip(o.mission, 240), results, needsApproval: clip(o.needsApproval, 160) || "Everything that leaves the app." };
  } catch {
    return null;
  }
}

/**
 * A starting point made without AI: the sentence becomes the mission and a
 * few words from it the name. The owner edits it before it opens.
 */
export function proposeFloor(sentence: string): FloorSpec {
  const clean = sentence.trim().replace(/[.!?]+$/, "");
  const stop = /^(i|we|need|someone|somebody|to|a|an|the|our|my|for|who|can|help|with|and|of|me|us|would|like|want|je|nous|besoin|de|quelqu'un|pour|qui|nos|notre|mes|les|des|un|une|le|la|gérer|manage|handle)$/i;
  const words = clean.split(/\s+/).filter((w) => w.length > 2 && !stop.test(w) && !/^\d+$/.test(w));
  const name = words.slice(-2).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ") || "Custom floor";
  return {
    name,
    short: name,
    lead: `${name} agent`,
    mission: clean ? `${clean[0].toUpperCase()}${clean.slice(1)}.` : "",
    results: ["Weekly plan", "Checklists", "Replies to prepare", "Short reports"],
    needsApproval: "Everything that leaves the app.",
  };
}

/** "doc:marketing:post-plan" → "Marketing drafts (post-plan)". */
export function kindLabel(kind: string): string {
  const [what, dept, skill] = kind.split(":");
  if (what === "doc" && dept) return `${spec(dept as DepartmentId).name} drafts${skill && skill !== "general" ? ` (${skill})` : ""}`;
  return kind;
}
