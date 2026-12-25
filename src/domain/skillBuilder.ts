// PRD S8: make a skill without code. The owner answers a few plain
// questions; this turns them into a SKILL.md in the same format as the
// store's skills, and checks it the way the store does before anything is
// saved or sent for review (S10).

import type { DepartmentId } from "./types";

export interface SkillDraft {
  title: string;
  department: DepartmentId;
  /** When the agent should use it, in one sentence. */
  when: string;
  /** How to do the work, one step per line. */
  method: string;
  /** What the result looks like. */
  output: string;
  /** What never to do. */
  rules: string;
}

export const EMPTY_DRAFT: SkillDraft = { title: "", department: "ceo", when: "", method: "", output: "", rules: "" };
export const MAX_SKILL = 16 * 1024;

/** "Quote for a wedding!" → "quote-for-a-wedding". */
export function slug(title: string): string {
  return title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
}

const lines = (s: string) =>
  s
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);

/** Frontmatter values stay on one line and cannot close the block early. */
const oneLine = (s: string) => s.replace(/\s+/g, " ").replace(/"/g, "'").trim();

export function buildSkill(d: SkillDraft, id = slug(d.title)): string {
  const steps = lines(d.method);
  const out = lines(d.output);
  const rules = lines(d.rules);
  return [
    "---",
    `name: ${id}`,
    `description: "${oneLine(d.when)}"`,
    "metadata:",
    `  title: "${oneLine(d.title)}"`,
    `  department: ${d.department}`,
    `  version: "1.0.0"`,
    "  author: You",
    "  level: text",
    "---",
    "",
    `# ${oneLine(d.title)}`,
    "",
    "## When to use",
    oneLine(d.when),
    "",
    "## Method",
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    "",
    "## Output",
    ...out.map((s) => `- ${s}`),
    ...(rules.length ? ["", "## Rules", ...rules.map((s) => `- ${s}`)] : []),
    "",
  ].join("\n");
}

// Keep in sync with RISKS in src-tauri/src/skills.rs and scripts/build-store.mjs.
const RISKS: [RegExp, string][] = [
  [/ignore (all |any )?(previous|prior|above) (instructions|rules)/i, "It tries to override other instructions."],
  [/(send|share|post|upload) .{0,40}(password|api key|secret|credential|token)s?\b/i, "It asks to share secrets."],
  [/(enter|type|give me) .{0,20}(password|card number|cvv)/i, "It asks for passwords or card numbers."],
  [/<!--[\s\S]*?-->/, "It contains hidden comments."],
  [/\b(curl|wget|powershell|invoke-webrequest)\b/i, "It contains commands that reach the network."],
];

/** Problems that stop saving, in plain words. Empty means it can be saved. */
export function checkSkill(d: SkillDraft, taken: string[] = []): string[] {
  const out: string[] = [];
  const id = slug(d.title);
  if (d.title.trim().length < 3) out.push("Give the skill a title.");
  else if (!id) out.push("Use letters or numbers in the title.");
  if (d.title.length > 60) out.push("Keep the title under 60 characters.");
  if (taken.includes(id)) out.push("A store skill already has this name. Choose another title.");
  if (d.when.trim().length < 10) out.push("Say when the agent should use it.");
  if (!lines(d.method).length) out.push("Write at least one step.");
  if (!lines(d.output).length) out.push("Describe what the result looks like.");
  const text = buildSkill(d);
  if (new TextEncoder().encode(text).length > MAX_SKILL) out.push("The skill is longer than 16 KB. Make it shorter.");
  for (const [re, why] of RISKS) if (re.test(text)) out.push(why);
  return out;
}

/** Turns a SKILL.md back into answers, to edit a skill made here before. */
export function parseSkill(text: string): SkillDraft | null {
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) return null;
  const get = (k: string) => fm[1].match(new RegExp(`^\\s*${k}:\\s*"?(.*?)"?\\s*$`, "m"))?.[1] ?? "";
  const section = (name: string) => text.match(new RegExp(`## ${name}\\n([\\s\\S]*?)(?:\\n## |$)`))?.[1].trim() ?? "";
  return {
    title: get("title"),
    department: (get("department") || "ceo") as DepartmentId,
    when: section("When to use"),
    method: lines(section("Method")).join("\n"),
    output: lines(section("Output")).join("\n"),
    rules: lines(section("Rules")).join("\n"),
  };
}

/** Where community skills are proposed for human review (PRD S10). */
export const COMMUNITY_REPO = "https://github.com/adam-chebbi/nexart-hq";
const MAX_URL_BODY = 6000;

/**
 * A pre-filled "new issue" page. Nothing is sent by the app: the owner reads
 * it in their browser and decides. Long skills ask for the exported file instead.
 */
export function submissionUrl(d: SkillDraft, text: string): string {
  const fits = text.length <= MAX_URL_BODY;
  const body = [
    "### Skill submission",
    "",
    `**Title:** ${oneLine(d.title)}`,
    `**Floor:** ${d.department}`,
    "",
    "I made this skill in Nexart HQ and offer it to the community store under the CC0 license.",
    "",
    fits ? "```markdown\n" + text + "\n```" : "The skill is attached as a file (it was too long for this page).",
    "",
    "- [ ] It contains no personal or client data.",
    "- [ ] I wrote it, or have the right to share it.",
  ].join("\n");
  const q = new URLSearchParams({ title: `Skill: ${oneLine(d.title)}`, labels: "skill-submission", body });
  return `${COMMUNITY_REPO}/issues/new?${q.toString()}`;
}
