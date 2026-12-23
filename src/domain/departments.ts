import type { Department, DepartmentId, Profile } from "./types";

interface DepartmentSpec {
  name: string;
  short: string;
  lead: string;
  mission: string;
  results: string[];
  needsApproval: string;
}

// PRD 10.1. Board is the user; every other floor has one lead agent.
export const DEPARTMENTS: Record<DepartmentId, DepartmentSpec> = {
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
export const FLOOR_ORDER: DepartmentId[] = [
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

export function sortFloors<T extends { id: DepartmentId }>(list: T[]): T[] {
  return [...list].sort((a, b) => FLOOR_ORDER.indexOf(a.id) - FLOOR_ORDER.indexOf(b.id));
}

/** The one-page charter, in plain words, that the agent reads and the user can edit. */
export function charter(id: DepartmentId, profile: Profile): string {
  const d = DEPARTMENTS[id];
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
  const d = DEPARTMENTS[id];
  return { id, name: d.name, lead: d.lead, charter: charter(id, profile) };
}
