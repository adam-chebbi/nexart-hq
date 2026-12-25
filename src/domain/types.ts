import type { ToolAction } from "./tools";
// Shapes shared by the interface and the Rust core (src-tauri/src/workspace.rs).
// Keep the field names in sync with the `serde(rename_all = "camelCase")` structs.

export type Stage = "idea" | "started" | "running" | "growing";
export type TeamSize = "solo" | "2-5" | "6-50" | "more";
export type TimeEater = "customers" | "clients" | "content" | "admin" | "planning" | "building";
export type PackId = "shop-online" | "shop-local" | "beauty" | "freelancer" | "agency" | "software" | "custom";
/** A floor the user described in one sentence (PRD 10.2). */
export type CustomId = `custom-${string}`;
export type DepartmentId = StandardId | CustomId;
export type StandardId =
  | "board"
  | "ceo"
  | "finance"
  | "legal"
  | "sales"
  | "marketing"
  | "product"
  | "engineering"
  | "delivery"
  | "support"
  | "operations"
  | "people";

/** Everything the onboarding panel learned. `null` means "not answered yet". */
export interface Profile {
  sentence: string;
  name: string | null;
  stage: Stage | null;
  team: TeamSize | null;
  timeEaters: TimeEater[];
  language: "en" | "fr" | "ar";
  currency: string;
  pack: PackId;
  /** Adaptive answers, keyed by question id. */
  details: Record<string, string>;
}

/** Role, tasks and limits of a floor, in plain words. */
export interface FloorSpec {
  name: string;
  short: string;
  lead: string;
  mission: string;
  results: string[];
  needsApproval: string;
}

export type TrustLevel = 1 | 2 | 3;

export interface Department {
  id: DepartmentId;
  name: string;
  lead: string;
  charter: string;
  /** A paused floor takes no new work (PRD D1, T6). */
  paused?: boolean;
  /** PRD 14.1: 1 Suggest, 2 Prepare, 3 Act with limits. */
  trust?: TrustLevel;
  /** Kinds of draft filed without a click, at level 3 only (PRD 14.3). */
  allow?: string[];
  /** Position set when the owner reorders the building. */
  rank?: number | null;
  /** Role of a custom floor (PRD 10.2). */
  spec?: FloorSpec | null;
  /** This floor's own AI choice (PRD A6). Absent: the company's choice. */
  ai?: FloorAi | null;
  /** This floor's own 30-day token budget (PRD K2). */
  budget?: number | null;
}

/** "none" keeps the floor's work on this computer: templates, no provider. */
export type FloorAi = { mode: "none" } | { provider: string; model: string };

export interface FloorPatch {
  name?: string;
  lead?: string;
  paused?: boolean;
  trust?: TrustLevel;
  /** null goes back to the company's choice. */
  ai?: FloorAi | null;
  /** Tokens per 30 days; null removes the floor's own budget. */
  budget?: number | null;
}

/** Which AI prepared a draft (PRD A8: the user sees that data left the computer). */
export interface AiSource {
  provider: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export type ApprovalStatus = "waiting" | "approved" | "rejected";

export interface Approval {
  id: string;
  departmentId: DepartmentId;
  title: string;
  reason: string;
  affects: string;
  content: string;
  canUndo: boolean;
  status: ApprovalStatus;
  createdAt: number;
  decidedAt: number | null;
  file: string | null;
  source?: AiSource | null;
  /** A connected tool call that runs only when approved. */
  action?: ToolAction | null;
  /** What sort of work this is, for "Always allow this kind" (PRD 14.3). */
  kind?: string | null;
  /** Filed by the floor's own allowance (level 3), not by a click. */
  auto?: boolean;
  /** The teammate who decided, when seats are named (PRD D9). */
  decidedBy?: string | null;
}

export type NewApproval = Pick<Approval, "departmentId" | "title" | "reason" | "affects" | "content" | "canUndo"> & { source?: AiSource | null; action?: ToolAction | null; kind?: string | null };

export interface CompanyEvent {
  id: string;
  at: number;
  kind:
    | "company_opened"
    | "department_created"
    | "department_closed"
    | "approval_requested"
    | "approval_approved"
    | "approval_rejected"
    | "ai_call"
    | "ai_stopped"
    | "ai_resumed"
    | "skill_installed"
    | "skill_removed"
    | "skill_blocked"
    | "restored"
    | "post_saved"
    | "post_deleted"
    | "post_approved"
    | "post_published"
    | "leads_saved"
    | "lead_opted_out"
    | "lock_enabled"
    | "lock_disabled"
    | "billing_saved"
    | "doc_saved"
    | "doc_issued"
    | "doc_status"
    | "doc_deleted"
    | "department_changed"
    | "memory_changed"
    | "exported"
    | "company_changed"
    | "media_added"
    | "media_removed"
    | "mail_sent"
    | "task_changed"
    | "person_changed"
    | "checkin"
    | "comment_replied"
    | "seat_named";
  departmentId: DepartmentId | null;
  summary: string;
  /** The teammate whose computer did it (PRD D9). */
  by?: string | null;
}

export interface Snapshot {
  root: string;
  /** company.md as it is on disk. */
  brief: string;
  state: {
    profile: Profile;
    departments: Department[];
    approvals: Approval[];
    skills?: InstalledSkill[];
    posts?: Post[];
    leads?: Lead[];
    docs?: Doc[];
    billing?: Billing | null;
    tasks?: Task[];
    people?: Person[];
  };
  events: CompanyEvent[];
  /** Each floor's memory.md, one line per item (PRD 10.3). */
  memory?: Record<string, string[]>;
  /** Changes when any record changes on disk (PRD D9). */
  stamp?: string;
  /** Second copies a sync service kept after two computers saved at once. */
  conflicts?: string[];
}

export interface NewCompany {
  name: string;
  profile: Profile;
  brief: string;
  departments: Department[];
  approvals: NewApproval[];
}

/** One skill in the catalog that ships with the app (skills/catalog.json). */
export interface CatalogSkill {
  id: string;
  title: string;
  description: string;
  department: DepartmentId;
  version: string;
  level: string;
  author: string;
  bytes: number;
  sha256: string;
}

/** A skill copied into the company's skills/ folder. */
export interface InstalledSkill {
  id: string;
  title: string;
  description: string;
  department: DepartmentId;
  version: string;
  sha256: string;
  installedAt: number;
  /** "bundled", "store", "unverified store" or "link". */
  source?: string;
  /** The version an update replaced, for a one-click return. */
  previous?: { version: string; sha256: string } | null;
}

export interface StoreSkill extends CatalogSkill {
  path: string;
  license: string;
  category: string;
  changes: string;
}

export interface StoreCatalog {
  name: string;
  updated: string;
  source: string;
  verified: boolean;
  note: string | null;
  skills: StoreSkill[];
}

export interface LinkPreview {
  url: string;
  id: string;
  title: string;
  description: string;
  sha256: string;
  risks: string[];
  text: string;
}

export interface LockStatus {
  open: boolean;
  encrypted: boolean;
  unlocked: boolean;
  remembered: boolean;
  name: string | null;
}

export interface UpdateInfo {
  version: string;
  current: string;
  notes: string | null;
  date: string | null;
}

export type NetworkId = "instagram" | "facebook" | "linkedin" | "x" | "threads" | "tiktok" | "bluesky" | "mastodon" | "pinterest" | "telegram" | "discord";

export interface Post {
  id: string;
  title: string;
  text: string;
  variants: Partial<Record<NetworkId, string>>;
  networks: NetworkId[];
  /** YYYY-MM-DD */
  date: string;
  time: string | null;
  status: "draft" | "approved";
  published: Partial<Record<NetworkId, { at: number; how: "direct" | "assisted"; url: string | null; remote?: string | null }>>;
  createdAt: number;
  /** Library files to attach, as media/<name> (PRD M5). */
  media?: string[];
}

export type PostInput = Pick<Post, "title" | "text" | "variants" | "networks" | "date"> & { id?: string; time?: string | null; media?: string[] };

export type LeadStatus = "new" | "contacted" | "replied" | "client" | "no";

export interface Lead {
  id: string;
  name: string;
  category: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  openingHours: string | null;
  lat: number | null;
  lon: number | null;
  source: string;
  sourceUrl: string;
  fetchedAt: number;
  /** When the status last changed; 0 if unknown. */
  statusAt?: number;
  license: string;
  status: LeadStatus;
  optedOut: boolean;
  notes: string;
}

export interface ClientQuery {
  category: string;
  place: string;
  country: string | null;
  withoutWebsite: boolean;
  limit: number;
}

/** Token use in the last 30 days, from .nexart/usage.jsonl. */
export interface UsageSummary {
  since: number;
  calls: number;
  cachedCalls: number;
  used: number;
  /** About how many tokens the same work would have used without the Token Saver. */
  baseline: number;
  budget: number | null;
  byDepartment: { key: string; calls: number; used: number }[];
  byModel: { key: string; calls: number; used: number }[];
}

// ---------- invoices and quotes (src-tauri/src/finance.rs) ----------

export type DocKind = "invoice" | "quote";
export type DocStatus = "draft" | "sent" | "paid" | "accepted" | "declined" | "cancelled";

export interface Party {
  name: string;
  address: string;
  email: string;
  taxId: string;
}

export interface Line {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface Billing {
  legalName: string;
  address: string;
  email: string;
  taxId: string;
  paymentDetails: string;
  vatRate: number;
  dueDays: number;
  footer: string;
}

export interface Doc {
  id: string;
  kind: DocKind;
  number: string;
  client: Party;
  items: Line[];
  vatRate: number;
  currency: string;
  issued: string;
  due: string;
  status: DocStatus;
  notes: string;
  createdAt: number;
  statusAt: number;
  file: string | null;
  fromQuote: string | null;
}

export interface DocInput {
  id?: string;
  kind: DocKind;
  client: Party;
  items: Line[];
  vatRate: number;
  currency: string;
  issued: string;
  due: string;
  notes: string;
}

/** PRD 9.2 Work: a task as a list, board or calendar item. */
export type TaskStatus = "todo" | "doing" | "done";
export interface Task {
  id: string;
  title: string;
  notes: string;
  departmentId: DepartmentId | null;
  status: TaskStatus;
  /** YYYY-MM-DD */
  due: string | null;
  createdAt: number;
  doneAt: number | null;
}

/** PRD 9.2 People: real people the company works with. Agents come from the floors. */
export type PersonKind = "teammate" | "client" | "supplier" | "other";
export interface Person {
  id: string;
  name: string;
  kind: PersonKind;
  role: string;
  email: string | null;
  phone: string | null;
  notes: string;
  createdAt: number;
}

/** A web page read for onboarding (PRD N9). */
export interface SiteText {
  url: string;
  title: string;
  siteName: string;
  description: string;
  language: string;
  text: string;
}

/** One company in the City view (PRD T13). */
export interface CompanySummary {
  root: string;
  name: string;
  locked: boolean;
  floors: DepartmentId[];
  waiting: number;
  current: boolean;
}

/** A comment on one of the owner's posts (PRD M8). */
export interface SocialComment {
  network: NetworkId;
  postId: string;
  id: string;
  author: string;
  text: string;
  at: string;
  url: string | null;
}

/** Numbers a network gave for a post (PRD M9). null = not available. */
export interface PostMetrics {
  likes: number | null;
  reposts: number | null;
  replies: number | null;
  views: number | null;
}
