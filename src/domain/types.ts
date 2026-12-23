// Shapes shared by the interface and the Rust core (src-tauri/src/workspace.rs).
// Keep the field names in sync with the `serde(rename_all = "camelCase")` structs.

export type Stage = "idea" | "started" | "running" | "growing";
export type TeamSize = "solo" | "2-5" | "6-50" | "more";
export type TimeEater = "customers" | "clients" | "content" | "admin" | "planning" | "building";
export type PackId = "shop-online" | "shop-local" | "beauty" | "freelancer" | "agency" | "software" | "custom";
export type DepartmentId =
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
  language: "en" | "fr";
  currency: string;
  pack: PackId;
  /** Adaptive answers, keyed by question id. */
  details: Record<string, string>;
}

export interface Department {
  id: DepartmentId;
  name: string;
  lead: string;
  charter: string;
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
}

export type NewApproval = Pick<Approval, "departmentId" | "title" | "reason" | "affects" | "content" | "canUndo"> & { source?: AiSource | null };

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
    | "restored";
  departmentId: DepartmentId | null;
  summary: string;
}

export interface Snapshot {
  root: string;
  /** company.md as it is on disk. */
  brief: string;
  state: { profile: Profile; departments: Department[]; approvals: Approval[]; skills?: InstalledSkill[] };
  events: CompanyEvent[];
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
