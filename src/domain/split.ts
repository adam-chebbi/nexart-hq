// PRD D2: the CEO splits one request into parts, each floor prepares its
// part, and the CEO combines them into one summary for the owner.
import type { DepartmentId } from "./types";

export interface Part {
  floor: DepartmentId;
  part: string;
}

/** At most this many floors work on one split request. */
export const MAX_PARTS = 4;

export function splitPrompt(floors: { id: DepartmentId; name: string; mission: string }[]): string {
  const list = floors.map((f) => `- ${f.id}: ${f.name}. ${f.mission}`).join("\n");
  return [
    "You are the CEO. Split the owner's request into parts for the floors below.",
    `Use 1 to ${MAX_PARTS} parts, at most one per floor. Leave out floors that have nothing to add.`,
    "Each part says in one or two sentences what that floor prepares.",
    'Reply with JSON only, no other text: [{"floor":"<id>","part":"<what this floor prepares>"}]',
    "",
    "Floors:",
    list,
  ].join("\n");
}

/** Reads the CEO's plan; returns null when it is not usable. */
export function parseSplit(text: string, ids: DepartmentId[]): Part[] | null {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const parts: Part[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const floor = String((item as { floor?: unknown }).floor ?? "").trim() as DepartmentId;
    const part = String((item as { part?: unknown }).part ?? "").trim();
    if (!ids.includes(floor) || !part || seen.has(floor)) continue;
    seen.add(floor);
    parts.push({ floor, part: part.slice(0, 600) });
    if (parts.length === MAX_PARTS) break;
  }
  return parts.length ? parts : null;
}

/** Without a usable plan, each routed floor takes the whole request. */
export function fallbackSplit(text: string, routed: DepartmentId[]): Part[] {
  return routed
    .filter((d) => d !== "ceo" && d !== "board")
    .slice(0, MAX_PARTS)
    .map((floor) => ({ floor, part: text.trim() }));
}

/** What one floor is asked, with the whole request for context. */
export function partRequest(part: string, whole: string): string {
  return `${part}\n\nThis is your part of the owner's request: "${whole.trim()}". Other floors prepare the other parts; do only yours.`;
}

export const COMBINE_PROMPT = [
  "You are the CEO. The floors prepared the parts below for one request from the owner.",
  "Write one short summary: what each floor prepared, how the parts fit together, any gap or conflict between them, and the one or two things the owner should decide or do next.",
  "Do not repeat the parts in full. Plain words, short sections.",
].join(" ");

export function planMarkdown(parts: Part[], name: (id: DepartmentId) => string): string {
  return parts.map((p, i) => `${i + 1}. **${name(p.floor)}**: ${p.part}`).join("\n");
}
