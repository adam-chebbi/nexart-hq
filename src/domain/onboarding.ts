// The onboarding panel's built-in question tree (PRD 7.6). It runs without
// internet and without the AI model (N7): plain rules, zero tokens.

import type { DepartmentId, PackId, Profile, Stage, TeamSize, TimeEater } from "./types";

export interface Choice<T extends string> {
  value: T;
  label: string;
}

export const STAGES: Choice<Stage>[] = [
  { value: "idea", label: "Only an idea" },
  { value: "started", label: "Just started" },
  { value: "running", label: "Running" },
  { value: "growing", label: "Growing" },
];

export const TEAMS: Choice<TeamSize>[] = [
  { value: "solo", label: "Only me" },
  { value: "2-5", label: "2 to 5" },
  { value: "6-50", label: "6 to 50" },
  { value: "more", label: "More" },
];

export const TIME_EATERS: Choice<TimeEater>[] = [
  { value: "customers", label: "Answering customers" },
  { value: "clients", label: "Finding clients" },
  { value: "content", label: "Posting content" },
  { value: "admin", label: "Invoices, admin" },
  { value: "planning", label: "Planning, deciding" },
  { value: "building", label: "Building the product" },
];

export const CURRENCIES = ["EUR", "USD", "TND", "GBP", "CAD", "MAD", "CHF"];

export const PACKS: Record<PackId, { label: string; describe: string }> = {
  "shop-online": { label: "Online shop", describe: "sells products online" },
  "shop-local": { label: "Local shop or restaurant", describe: "serves customers on site" },
  beauty: { label: "Beauty & wellness", describe: "offers care services by appointment" },
  freelancer: { label: "Freelancer", describe: "sells their own skills to clients" },
  agency: { label: "Agency or consulting", describe: "delivers projects for client accounts" },
  software: { label: "Software startup", describe: "builds a software product" },
  custom: { label: "Your own kind of business", describe: "has its own way of working" },
};

// Checked in this order; the first pack with a matching word wins.
const PACK_WORDS: [PackId, RegExp][] = [
  ["software", /\b(saas|app|apps|software|platform|startup|api|logiciel|plateforme)\b/i],
  ["beauty", /\b(salon|spa|beauty|nails?|hair|barber|massage|wellness|coiffure|beaut[eé]|esth[eé]tique|ongles)\b/i],
  ["agency", /\b(agency|consult\w*|studio|agence|conseil)\b/i],
  ["shop-local", /\b(restaurant|caf[eé]|bakery|boulangerie|bar|shop in|store in|boutique|bistro|kitchen|food truck|traiteur)\b/i],
  ["shop-online", /\b(sell|selling|shop|store|e-?commerce|etsy|shopify|instagram|vends?|vendre|handmade|products?)\b/i],
  ["freelancer", /\b(freelanc\w*|designer|developer|writer|photographer|translator|coach|independent|ind[eé]pendant|consultant)\b/i],
];

export function detectPack(sentence: string): PackId {
  for (const [pack, words] of PACK_WORDS) {
    if (words.test(sentence)) return pack;
  }
  return "custom";
}

/** PRD N8: "I don't know yet" is a good answer; the CEO floor turns it into a decision note. */
export const UNDECIDED = "Not decided yet";

export interface AdaptiveQuestion {
  id: string;
  question: string;
  why: string;
  choices: string[];
}

// PRD 7.6 "Examples of adaptive questions". Every one can be skipped.
export const ADAPTIVE: Record<PackId, AdaptiveQuestion[]> = {
  "shop-online": [
    { id: "orders_from", question: "Where do orders arrive?", why: "So Support and Operations watch the right place.", choices: ["Instagram messages", "My own website", "Etsy or a marketplace", "Several places"] },
    { id: "orders_week", question: "How many orders a week?", why: "To size the work and the reminders.", choices: ["Fewer than 10", "10 to 50", "More than 50", "None yet"] },
    { id: "customers_ask", question: "What do customers ask most?", why: "Support prepares replies for this first.", choices: ["Delivery time", "Prices and custom orders", "Returns", "Product details"] },
  ],
  "shop-local": [
    { id: "staff", question: "How many staff?", why: "To plan shifts and procedures.", choices: ["Only me", "2 to 5", "6 or more"] },
    { id: "shifts", question: "Who plans the shifts?", why: "Operations can prepare the schedule.", choices: ["I do", "A manager", "Nobody, it is informal"] },
    { id: "customers_find", question: "How do customers find you?", why: "Marketing focuses on what already works.", choices: ["Walking by", "Google Maps", "Social media", "Word of mouth"] },
  ],
  beauty: [
    { id: "bookings", question: "How are bookings made today?", why: "To prepare reminders that fit.", choices: ["Phone", "Messages", "A booking app", "Walk-ins"] },
    { id: "no_shows", question: "Are missed appointments a problem?", why: "Reminders can reduce them.", choices: ["Yes, often", "Sometimes", "Rarely"] },
    { id: "services", question: "How many services do you offer?", why: "For the service menu.", choices: ["1 to 5", "6 to 15", "More than 15"] },
  ],
  freelancer: [
    { id: "find_clients", question: "How do you find clients today?", why: "Sales starts from what already works.", choices: ["Referrals", "Platforms like Malt or Upwork", "LinkedIn", "I don't yet"] },
    { id: "pricing", question: "Fixed price or hourly?", why: "For proposals and invoices.", choices: ["Fixed price", "Hourly or daily", "Both"] },
  ],
  agency: [
    { id: "accounts", question: "How many active clients?", why: "Delivery tracks each account.", choices: ["1 to 3", "4 to 10", "More than 10"] },
    { id: "report", question: "Do clients expect a regular report?", why: "Delivery can prepare it.", choices: ["Weekly", "Monthly", "No"] },
  ],
  software: [
    { id: "for_who", question: "Who is it for?", why: "Every floor writes for this person.", choices: ["Consumers", "Small businesses", "Large companies", "Developers"] },
    { id: "users", question: "Do you already have users?", why: "To choose between finding users and keeping them.", choices: ["Not yet", "A few testers", "Paying users"] },
  ],
  custom: [
    { id: "who_problem", question: "Who are your customers?", why: "Every floor writes for them.", choices: ["People", "Businesses", "Both"] },
    { id: "tried", question: "How do they reach you today?", why: "Marketing starts from what works.", choices: ["Word of mouth", "Online", "In person", "Not yet"] },
  ],
};

export function adaptiveQuestions(profile: Profile): AdaptiveQuestion[] {
  const list = [...ADAPTIVE[profile.pack]];
  if (profile.stage === "idea") {
    list.unshift({ id: "tried_so_far", question: "What have you tried so far?", why: "So nobody repeats work you did.", choices: ["Nothing yet", "Talked to people", "A first version", "A first sale"] });
  }
  if (profile.team && profile.team !== "solo") {
    list.push({ id: "weekly_report", question: "Which report do you wait for every week?", why: "The CEO agent prepares it.", choices: ["Sales", "Money", "Projects", "None"] });
  }
  // N4: never ask what is already known.
  return list.filter((q) => !(q.id in profile.details));
}

/**
 * The floors to open first: three or four, not twelve (PRD 7.6).
 * Board and CEO are always there; the rest follows the time-eaters, then the pack.
 */
export function suggestFloors(profile: Profile): DepartmentId[] {
  const fromTime: Record<TimeEater, DepartmentId> = {
    customers: "support",
    clients: "sales",
    content: "marketing",
    admin: "finance",
    planning: "ceo",
    building: profile.pack === "software" ? "engineering" : "product",
  };
  const fromPack: Record<PackId, DepartmentId[]> = {
    "shop-online": ["marketing", "support", "finance"],
    "shop-local": ["operations", "marketing", "finance"],
    beauty: ["support", "marketing", "finance"],
    freelancer: ["sales", "finance", "delivery"],
    agency: ["sales", "delivery", "finance"],
    software: ["product", "engineering", "marketing"],
    custom: ["marketing", "sales", "finance"],
  };

  const floors: DepartmentId[] = ["board", "ceo"];
  const add = (id: DepartmentId) => {
    if (!floors.includes(id) && floors.length < 5) floors.push(id);
  };
  profile.timeEaters.forEach((t) => add(fromTime[t]));
  fromPack[profile.pack].forEach(add);
  return floors;
}

/** "Not sure yet" is a good answer (N8): offer names from the user's own sentence. */
export function suggestNames(sentence: string): string[] {
  const stop = new Set(["i", "we", "a", "an", "the", "and", "on", "in", "for", "to", "of", "my", "our", "sell", "make", "build", "with", "je", "nous", "des", "les", "une", "un", "pour", "sur", "de", "et"]);
  const words = sentence
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !stop.has(w));
  const key = words[words.length - 1] ?? words[0];
  if (!key) return ["First Light Co.", "Northside Studio", "Open Door Works"];
  const cap = key[0].toUpperCase() + key.slice(1);
  return [`${cap} House`, `First Light ${cap}`, `${cap} & Co.`];
}

export function emptyProfile(): Profile {
  return {
    sentence: "",
    name: null,
    stage: null,
    team: null,
    timeEaters: [],
    language: "en",
    currency: "EUR",
    pack: "custom",
    details: {},
  };
}
