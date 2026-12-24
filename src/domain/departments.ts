import type { Department, DepartmentId, FloorSpec, Profile, StandardId, TrustLevel } from "./types";

type DepartmentSpec = FloorSpec;

// PRD 10.1. Board is the user; every other floor has one lead agent.
export const DEPARTMENTS: Record<StandardId, DepartmentSpec> = {
  board: {
    name: "Board",
    short: "Board",
    lead: "You",
    mission: "Set goals and limits, and decide.",
    results: ["Decisions", "Goals", "Limits"],
    needsApproval: "You are the approval.",
  },
  ceo: {
    name: "CEO office",
    short: "CEO",
    lead: "CEO agent",
    mission: "Turn the goals into a daily plan, hand work to the right floor and report back.",
    results: ["Daily plan", "Delegation", "Weekly report", "Decision memos"],
    needsApproval: "Changing goals.",
  },
  finance: {
    name: "Finance",
    short: "Finance",
    lead: "Finance agent",
    mission: "Keep the money clear: prices, invoices, expenses and cash.",
    results: ["Invoices", "Expenses", "Cash forecast", "Price calculation"],
    needsApproval: "Sending an invoice and any payment step.",
  },
  legal: {
    name: "Legal & Compliance",
    short: "Legal",
    lead: "Legal assistant",
    mission: "Draft contracts and policies, track deadlines, and prepare questions for a lawyer.",
    results: ["Contract drafts", "Policy drafts", "Deadlines", "Questions for a lawyer"],
    needsApproval: "Everything that leaves the app.",
  },
  sales: {
    name: "Sales",
    short: "Sales",
    lead: "Sales agent",
    mission: "Find the right clients, prepare offers and follow up.",
    results: ["Prospect research", "Offers", "Follow-ups", "Simple CRM"],
    needsApproval: "The first message to anyone and every new template.",
  },
  marketing: {
    name: "Marketing",
    short: "Marketing",
    lead: "Marketing agent",
    mission: "Make the company known: posts, campaigns and a steady calendar.",
    results: ["Posts", "Campaigns", "Brand kit", "Content calendar"],
    needsApproval: "Publishing.",
  },
  product: {
    name: "Product",
    short: "Product",
    lead: "Product agent",
    mission: "Decide what to build next from research and feedback.",
    results: ["Research", "Specifications", "Roadmap", "Feedback summary"],
    needsApproval: "Changing the roadmap.",
  },
  engineering: {
    name: "Engineering",
    short: "Eng.",
    lead: "Engineering agent",
    mission: "Build and test the software, and explain it simply.",
    results: ["Code", "Tests", "Documentation", "Technical plans"],
    needsApproval: "Running outside the safe folder and any release.",
  },
  delivery: {
    name: "Delivery",
    short: "Delivery",
    lead: "Project agent",
    mission: "Deliver client work on time: scope, plan, updates and handover.",
    results: ["Scope", "Planning", "Client updates", "Handover"],
    needsApproval: "Dates promised to clients.",
  },
  support: {
    name: "Support",
    short: "Support",
    lead: "Support agent",
    mission: "Answer customers well and fast, and learn from what they ask.",
    results: ["Reply drafts", "Help articles", "Issue sorting"],
    needsApproval: "Refunds, and sending replies until you trust it.",
  },
  operations: {
    name: "Operations",
    short: "Ops",
    lead: "Operations agent",
    mission: "Keep the business running: procedures, suppliers, stock and tools.",
    results: ["Procedures", "Suppliers", "Stock", "Tools"],
    needsApproval: "Orders.",
  },
  people: {
    name: "People",
    short: "People",
    lead: "HR agent",
    mission: "Help the team: job posts, onboarding and holiday planning.",
    results: ["Job posts", "Onboarding", "Holiday planning"],
    needsApproval: "Anything about a real person.",
  },
};

/** Building order, top to bottom. Board is always the roof. */
export const FLOOR_ORDER: StandardId[] = [
  "board",
  "ceo",
  "finance",
  "legal",
  "sales",
  "marketing",
  "product",
  "engineering",
  "delivery",
  "support",
  "operations",
  "people",
];

export const isStandard = (id: string): id is StandardId => id in DEPARTMENTS;

/** The owner's open floors, so renamed and custom floors read right everywhere. */
const open = new Map<string, Department>();

export function registerFloors(list: Department[]) {
  open.clear();
  for (const d of list) open.set(d.id, d);
}

/**
 * The role of any floor: the standard one, or a custom floor's own spec.
 * A renamed floor keeps its role and shows its new name.
 */
export function spec(id: DepartmentId): DepartmentSpec {
  const have = open.get(id);
  const base: DepartmentSpec = isStandard(id)
    ? DEPARTMENTS[id]
    : (have?.spec ?? { name: have?.name ?? id, short: have?.name ?? id, lead: have?.lead ?? "Agent", mission: "", results: [], needsApproval: "Everything that leaves the app." });
  if (!have || have.name === base.name) return base;
  return { ...base, name: have.name, short: have.name, lead: have.lead || base.lead };
}

export const TRUST_NAMES: Record<TrustLevel, string> = { 1: "Suggest", 2: "Prepare", 3: "Act with limits" };
export const TRUST_HELP: Record<TrustLevel, string> = {
  1: "Reads and prepares drafts. You decide everything.",
  2: "Also organizes files and internal tasks.",
  3: "Also repeats work you already allowed, inside your limits.",
};

const order = (d: { id: DepartmentId; rank?: number | null }) => {
  if (d.id === "board") return -2;
  if (d.id === "ceo") return -1;
  if (typeof d.rank === "number") return d.rank;
  const i = FLOOR_ORDER.indexOf(d.id as StandardId);
  return i < 0 ? 100 : i;
};

/** Building order, top to bottom: Board, CEO, then the owner's order or the standard one. */
export function sortFloors<T extends { id: DepartmentId; rank?: number | null }>(list: T[]): T[] {
  return [...list].sort((a, b) => order(a) - order(b));
}

/** The one-page charter, in plain words, that the agent reads and the user can edit. */
export function charter(id: DepartmentId, profile: Profile, custom?: DepartmentSpec): string {
  const d = custom ?? spec(id);
  const company = profile.name ?? "this company";
  return [
    `# ${d.name}: charter`,
    "",
    `**Company:** ${company}`,
    `**Lead:** ${d.lead}`,
    `**Trust level:** 1, Suggest. The agent reads and prepares drafts. You decide.`,
    "",
    "## Mission",
    d.mission,
    "",
    "## Typical results",
    ...d.results.map((r) => `- ${r}`),
    "",
    "## Always needs your approval",
    `- ${d.needsApproval}`,
    "- Spending or moving money, sending to someone new, publishing, signing, deleting for good,",
    "  creating an account, sharing personal data. This holds at every trust level.",
    "",
    "## Never",
    "- Enter card numbers or passwords, bypass a CAPTCHA, invent reviews, clients or results,",
    "  or claim to be human.",
    "",
  ].join("\n");
}

export function buildDepartment(id: DepartmentId, profile: Profile): Department {
  const d = spec(id);
  return { id, name: d.name, lead: d.lead, charter: charter(id, profile) };
}

/** A custom floor from the owner's edited proposal (PRD 10.2). Starts at level 1. */
export function buildCustom(s: DepartmentSpec, profile: Profile, taken: string[]): Department {
  const base =
    "custom-" +
    (s.name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[^a-z]+/g, "-")
      .replace(/^-|-$/g, "") || "floor");
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${"abcdefghij"[Math.min(n, 9)]}`;
  return { id: id as DepartmentId, name: s.name, lead: s.lead, charter: charter(id as DepartmentId, profile, s), trust: 1, spec: s };
}

/** PRD 14.2: kinds that always need a fresh approval, at every level. Mirrors workspace.rs. */
const ALWAYS_ASK = ["money", "send", "publish", "sign", "delete", "account", "personal", "install", "permission"];
export function alwaysAsks(kind: string): boolean {
  return kind
    .toLowerCase()
    .split(/[:\- ]/)
    .some((part) => ALWAYS_ASK.some((w) => part.startsWith(w)));
}

/** The kind of a floor's draft: one per floor and skill, so "always allow" stays narrow. */
export function draftKind(dept: DepartmentId, skill?: string | null): string {
  return `doc:${dept}:${skill ?? "general"}`;
}
