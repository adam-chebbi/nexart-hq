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
  kind: "company_opened" | "department_created" | "approval_requested" | "approval_approved" | "approval_rejected" | "ai_call";
  departmentId: DepartmentId | null;
  summary: string;
}

export interface Snapshot {
  root: string;
  /** company.md as it is on disk. */
  brief: string;
  state: { profile: Profile; departments: Department[]; approvals: Approval[] };
  events: CompanyEvent[];
}

export interface NewCompany {
  name: string;
  profile: Profile;
  brief: string;
  departments: Department[];
  approvals: NewApproval[];
}
