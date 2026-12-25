import type { McpServer, McpServerStatus, ToolMode } from "../domain/tools";
// One door to the company data. In the desktop app every call goes to the
// Rust core, which owns the files and the event log. In a plain browser
// (`pnpm dev`, for interface work only) a small local copy follows the same
// rules so the screens can be developed without the desktop shell.

import type { MailAccount, MailMessage, MailOutgoing } from "../domain/mail";
import { invoke } from "@tauri-apps/api/core";
import type { ModelInfo, ProviderId } from "../domain/providers";
import { addDays, daysBetween, isoToday, nextNumber, nextStatuses } from "../domain/finance";
import type {
  Approval,
  Billing,
  DocInput,
  DocStatus,
  CatalogSkill,
  CompanyEvent,
  Department,
  DepartmentId,
  Profile,
  Task,
  Person,
  FloorPatch,
  ClientQuery,
  InstalledSkill,
  Lead,
  LeadStatus,
  LinkPreview,
  LockStatus,
  NetworkId,
  NewApproval,
  PostInput,
  StoreCatalog,
  UpdateInfo,
  NewCompany,
  Snapshot,
  SiteText,
  CompanySummary,
  SocialComment,
  PostMetrics,
  UsageSummary,
} from "../domain/types";
import { alwaysAsks } from "../domain/departments";
import type { MediaItem } from "../domain/media";
import catalogFile from "../../skills/catalog.json";

export type SaverLevel = "maximum" | "balanced" | "quality";

/** AI settings without secrets, plus which providers have a key in the vault. */
export interface AiStatus {
  freeOnly: boolean;
  provider: ProviderId | null;
  model: string | null;
  urls: Partial<Record<ProviderId, string>>;
  /** An extra Skill Store address (https). */
  storeUrl: string | null;
  /** Token Saver level (PRD 13.4). */
  saver: SaverLevel;
  /** Most tokens in any 30 days; null means no limit. */
  budget: number | null;
  keys: Partial<Record<ProviderId, boolean>>;
  /** True after the emergency stop until the user resumes. */
  stopped: boolean;
}

export type AiSettings = Omit<AiStatus, "keys" | "stopped">;

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface ChatReply {
  text: string;
  provider: ProviderId;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Answered from the company's saved copy: no tokens spent. */
  cached: boolean;
}

export interface ChatRequest {
  provider: ProviderId;
  model: string;
  system: string;
  messages: ChatMessage[];
}

export interface Backend {
  readonly kind: "desktop" | "browser";
  load(): Promise<Snapshot | null>;
  create(input: NewCompany): Promise<Snapshot>;
  decide(id: string, approve: boolean, edited?: string): Promise<Snapshot>;
  close(): Promise<void>;
  reveal(relative?: string): Promise<void>;
  addDraft(draft: NewApproval): Promise<Snapshot>;
  aiStatus(): Promise<AiStatus>;
  aiSaveSettings(settings: AiSettings): Promise<AiStatus>;
  aiSetKey(provider: ProviderId, key: string): Promise<AiStatus>;
  aiForgetKey(provider: ProviderId): Promise<AiStatus>;
  aiModels(provider: ProviderId): Promise<ModelInfo[]>;
  /** `baselineTokens`: about how many input tokens this would take without the saver. */
  /** `fresh` skips the saved copy and asks the provider again. */
  aiChat(request: ChatRequest, departmentId?: DepartmentId, baselineTokens?: number, fresh?: boolean): Promise<ChatReply>;
  aiStop(): Promise<AiStatus>;
  /** Speech to text through Groq (free tier) or OpenAI; `audio` is base64. */
  aiTranscribe(audio: string, mime: string, language?: string): Promise<string>;
  /** PRD N9: reads a public web page as plain text. */
  siteRead(url: string): Promise<SiteText>;
  /** PRD T13: every company in the Nexart HQ folder, counts only. */
  companiesList(): Promise<CompanySummary[]>;
  companySwitch(root: string): Promise<Snapshot | null>;
  companyOpenFolder(root: string): Promise<Snapshot | null>;
  companyStamp(): Promise<string | null>;
  seatGet(): Promise<string | null>;
  seatSet(name: string): Promise<Snapshot | null>;
  /** Saves a picture, video or lobby card the owner chose to share; returns where. */
  shareSave(name: string, data: string): Promise<string>;
  aiResume(): Promise<AiStatus>;
  addFloor(department: Department): Promise<Snapshot>;
  removeFloor(id: DepartmentId): Promise<Snapshot>;
  /** Rename, pause or change the trust level of a floor (PRD D1, 14.1). */
  updateFloor(id: DepartmentId, patch: FloorPatch): Promise<Snapshot>;
  reorderFloors(ids: DepartmentId[]): Promise<Snapshot>;
  /** "Always allow this kind" (PRD 14.3). */
  allowKind(id: DepartmentId, kind: string, allow: boolean): Promise<Snapshot>;
  /** Replaces a floor's memory (PRD 10.3). */
  setMemory(id: DepartmentId, lines: string[]): Promise<Snapshot>;
  /** Settings → My company (PRD N11). */
  updateCompany(profile: Profile | null, brief: string | null): Promise<Snapshot>;
  /** PRD 14.5: a folder of normal files; returns its path. */
  exportEverything(): Promise<string>;
  /** PRD 14.5: deletes the company folder after the owner types its name. */
  deleteEverything(typed: string): Promise<void>;
  skillsCatalog(): Promise<CatalogSkill[]>;
  skillInstall(id: string): Promise<Snapshot>;
  /** PRD S8: saves a skill made in the builder into this company. */
  skillCreate(title: string, text: string, department: DepartmentId): Promise<Snapshot>;
  skillRemove(id: string): Promise<Snapshot>;
  skillRead(id: string): Promise<string>;
  usage(): Promise<UsageSummary>;
  cacheClear(): Promise<number>;
  backups(): Promise<number[]>;
  restore(day: number): Promise<Snapshot>;
  lockStatus(): Promise<LockStatus>;
  unlock(password: string, rememberHere: boolean): Promise<Snapshot>;
  lockEnable(password: string, rememberHere: boolean): Promise<Snapshot>;
  lockDisable(password: string): Promise<Snapshot>;
  lockNow(): Promise<void>;
  storeCatalog(): Promise<StoreCatalog>;
  storePreview(id: string): Promise<string>;
  storeInstall(id: string): Promise<Snapshot>;
  linkPreview(url: string): Promise<LinkPreview>;
  linkInstall(url: string, sha256: string, department: DepartmentId): Promise<Snapshot>;
  skillRollback(id: string): Promise<Snapshot>;
  updateCheck(): Promise<UpdateInfo | null>;
  updateInstall(): Promise<void>;
  socialSave(post: PostInput): Promise<Snapshot>;
  /** PRD M5: the media library in <company>/media. Files go as [name, base64]. */
  mediaList(): Promise<MediaItem[]>;
  /** PRD 9.2 Work and People. */
  taskSave(task: Task): Promise<Snapshot>;
  taskDelete(id: string): Promise<Snapshot>;
  personSave(person: Person): Promise<Snapshot>;
  personDelete(id: string): Promise<Snapshot>;
  mediaAdd(files: [string, string][]): Promise<MediaItem[]>;
  mediaCaption(name: string, text: string): Promise<MediaItem[]>;
  mediaRemove(name: string): Promise<MediaItem[]>;
  socialDelete(id: string): Promise<Snapshot>;
  socialApprove(ids: string[]): Promise<Snapshot>;
  socialMarkPublished(id: string, network: NetworkId): Promise<Snapshot>;
  socialPublish(id: string, network: NetworkId): Promise<Snapshot>;
  socialAccounts(): Promise<Partial<Record<NetworkId, string>>>;
  socialConnect(network: NetworkId, who: string, secret: string): Promise<Partial<Record<NetworkId, string>>>;
  /** PRD M8: comments on posts published directly, plus notes for networks that could not be read. */
  socialComments(): Promise<{ comments: SocialComment[]; notes: string[] }>;
  socialReply(network: NetworkId, commentId: string, text: string): Promise<string | null>;
  /** PRD M9: numbers per network for one post; null means not available. */
  socialResults(id: string): Promise<{ metrics: Partial<Record<NetworkId, PostMetrics>>; notes: string[] }>;
  socialDisconnect(network: NetworkId): Promise<Partial<Record<NetworkId, string>>>;
  clientsSearch(query: ClientQuery): Promise<Lead[]>;
  clientsSave(leads: Lead[]): Promise<Snapshot>;
  clientsUpdate(id: string, status: LeadStatus, notes: string): Promise<Snapshot>;
  clientsOptOut(id: string): Promise<Snapshot>;
  billingSave(billing: Billing): Promise<Snapshot>;
  docSave(doc: DocInput): Promise<Snapshot>;
  /** Numbers it, dates it today and writes the printable file. Sends nothing. */
  docIssue(id: string): Promise<Snapshot>;
  docSetStatus(id: string, status: DocStatus): Promise<Snapshot>;
  docDelete(id: string): Promise<Snapshot>;
  docFromQuote(id: string): Promise<Snapshot>;
  docOpen(id: string): Promise<void>;
  docPreview(id: string): Promise<string>;
  mailAccount(): Promise<MailAccount | null>;
  /** Tests both servers, then keeps the password in the system vault. */
  mailConnect(account: MailAccount, password: string): Promise<MailAccount>;
  mailDisconnect(): Promise<void>;
  /** The newest messages. Read-only on the server, kept in memory only. */
  mailList(limit?: number): Promise<MailMessage[]>;
  /** Sends exactly this text. Only call it after the owner pressed Send. */
  mailSend(out: MailOutgoing): Promise<void>;
  mcpServers(): Promise<McpServer[]>;
  /** Empty values in env keep what the vault already has. */
  mcpSaveServer(server: McpServer, env: Record<string, string>): Promise<McpServer[]>;
  mcpRemoveServer(id: string): Promise<McpServer[]>;
  mcpSetMode(id: string, tool: string, mode: ToolMode): Promise<McpServer[]>;
  /** Starts the connection and reads its tools. */
  mcpTools(id: string): Promise<McpServer[]>;
  /** Only for tools set to run by themselves; the core refuses the rest. */
  mcpCall(server: string, tool: string, args: Record<string, unknown>, departmentId?: DepartmentId): Promise<string>;
  /** Runs an approved tool call, then records the approval. */
  mcpApprove(id: string, edited?: string): Promise<Snapshot>;
  mcpServerStatus(): Promise<McpServerStatus>;
  mcpServerSet(on: boolean): Promise<McpServerStatus>;
  mcpClaudeAdd(): Promise<McpServerStatus>;
  licenseStatus(): Promise<LicenseStatus>;
  licenseActivate(key: string): Promise<LicenseStatus>;
  licenseRemove(): Promise<LicenseStatus>;
}

export interface License {
  v: number;
  plan: "year" | "lifetime";
  name: string;
  order: string;
  issued: string;
  until: string | null;
}

export interface LicenseStatus {
  pro: boolean;
  license: License | null;
  expired: boolean;
  freeDocsPerMonth: number;
  freeConnections: number;
}

const desktop: Backend = {
  kind: "desktop",
  load: () => invoke<Snapshot | null>("load_company"),
  create: (input) => invoke<Snapshot>("create_company", { input }),
  decide: (id, approve, edited) => invoke<Snapshot>("decide_approval", { id, approve, edited: edited ?? null }),
  close: () => invoke("close_company"),
  reveal: (relative) => invoke("reveal", { relative: relative ?? null }),
  addDraft: (draft) => invoke<Snapshot>("add_draft", { draft }),
  aiStatus: () => invoke<AiStatus>("ai_status"),
  aiSaveSettings: (settings) => invoke<AiStatus>("ai_save_settings", { settings }),
  aiSetKey: (provider, key) => invoke<AiStatus>("ai_set_key", { provider, key }),
  aiForgetKey: (provider) => invoke<AiStatus>("ai_forget_key", { provider }),
  aiModels: (provider) => invoke<ModelInfo[]>("ai_models", { provider }),
  aiChat: (request, departmentId, baselineTokens, fresh) =>
    invoke<ChatReply>("ai_chat", { request, departmentId: departmentId ?? null, baselineTokens: baselineTokens ?? null, fresh: fresh ?? false }),
  aiStop: () => invoke<AiStatus>("ai_stop"),
  aiResume: () => invoke<AiStatus>("ai_resume"),
  aiTranscribe: (audio, mime, language) => invoke<string>("ai_transcribe", { audio, mime, language: language ?? null }),
  siteRead: (url) => invoke<SiteText>("site_read", { url }),
  companiesList: () => invoke<CompanySummary[]>("companies_list"),
  companySwitch: (root) => invoke<Snapshot | null>("company_switch", { root }),
  companyOpenFolder: (root) => invoke<Snapshot | null>("company_open_folder", { root }),
  companyStamp: () => invoke<string | null>("company_stamp"),
  seatGet: () => invoke<string | null>("seat_get"),
  seatSet: (name) => invoke<Snapshot | null>("seat_set", { name }),
  shareSave: (name, data) => invoke<string>("share_save", { name, data }),
  addFloor: (department) => invoke<Snapshot>("add_floor", { department }),
  removeFloor: (id) => invoke<Snapshot>("remove_floor", { id }),
  updateFloor: (id, patch) => invoke<Snapshot>("update_floor", { id, patch }),
  reorderFloors: (ids) => invoke<Snapshot>("reorder_floors", { ids }),
  allowKind: (id, kind, allow) => invoke<Snapshot>("allow_kind", { id, kind, allow }),
  setMemory: (id, lines) => invoke<Snapshot>("set_memory", { id, lines }),
  updateCompany: (profile, brief) => invoke<Snapshot>("update_company", { profile, brief }),
  exportEverything: () => invoke<string>("export_everything"),
  deleteEverything: (typed) => invoke<void>("delete_everything", { typed }),
  skillsCatalog: () => invoke<CatalogSkill[]>("skills_catalog"),
  skillInstall: (id) => invoke<Snapshot>("skill_install", { id }),
  skillCreate: (title, text, department) => invoke<Snapshot>("skill_create", { title, text, department }),
  skillRemove: (id) => invoke<Snapshot>("skill_remove", { id }),
  skillRead: (id) => invoke<string>("skill_read", { id }),
  usage: () => invoke<UsageSummary>("usage_summary"),
  cacheClear: () => invoke<number>("cache_clear"),
  backups: () => invoke<number[]>("backups_list"),
  restore: (day) => invoke<Snapshot>("backup_restore", { day }),
  lockStatus: () => invoke<LockStatus>("lock_status"),
  unlock: (password, rememberHere) => invoke<Snapshot>("lock_unlock", { password, rememberHere }),
  lockEnable: (password, rememberHere) => invoke<Snapshot>("lock_enable", { password, rememberHere }),
  lockDisable: (password) => invoke<Snapshot>("lock_disable", { password }),
  lockNow: () => invoke("lock_now"),
  storeCatalog: () => invoke<StoreCatalog>("store_catalog"),
  storePreview: (id) => invoke<string>("store_preview", { id }),
  storeInstall: (id) => invoke<Snapshot>("store_install", { id }),
  linkPreview: (url) => invoke<LinkPreview>("skill_link_preview", { url }),
  linkInstall: (url, sha256, department) => invoke<Snapshot>("skill_link_install", { url, sha256, department }),
  skillRollback: (id) => invoke<Snapshot>("skill_rollback", { id }),
  updateCheck: () => invoke<UpdateInfo | null>("update_check"),
  updateInstall: () => invoke("update_install"),
  socialSave: (post) => invoke<Snapshot>("social_save", { post }),
  mediaList: () => invoke<MediaItem[]>("media_list"),
  taskSave: (task) => invoke<Snapshot>("task_save", { task }),
  taskDelete: (id) => invoke<Snapshot>("task_delete", { id }),
  personSave: (person) => invoke<Snapshot>("person_save", { person }),
  personDelete: (id) => invoke<Snapshot>("person_delete", { id }),
  mediaAdd: (files) => invoke<MediaItem[]>("media_add", { files }),
  mediaCaption: (name, text) => invoke<MediaItem[]>("media_caption", { name, text }),
  mediaRemove: (name) => invoke<MediaItem[]>("media_remove", { name }),
  socialDelete: (id) => invoke<Snapshot>("social_delete", { id }),
  socialApprove: (ids) => invoke<Snapshot>("social_approve", { ids }),
  socialMarkPublished: (id, network) => invoke<Snapshot>("social_mark_published", { id, network }),
  socialPublish: (id, network) => invoke<Snapshot>("social_publish", { id, network }),
  socialAccounts: () => invoke("social_accounts"),
  socialConnect: (network, who, secret) => invoke("social_connect", { network, who, secret }),
  socialComments: () => invoke("social_comments"),
  socialReply: (network, commentId, text) => invoke("social_reply", { network, commentId, text }),
  socialResults: (id) => invoke("social_results", { id }),
  socialDisconnect: (network) => invoke("social_disconnect", { network }),
  clientsSearch: (query) => invoke<Lead[]>("clients_search", { query }),
  clientsSave: (leads) => invoke<Snapshot>("clients_save", { leads }),
  clientsUpdate: (id, status, notes) => invoke<Snapshot>("clients_update", { id, status, notes }),
  clientsOptOut: (id) => invoke<Snapshot>("clients_opt_out", { id }),
  billingSave: (billing) => invoke<Snapshot>("finance_billing_save", { billing }),
  docSave: (doc) => invoke<Snapshot>("finance_save", { doc }),
  docIssue: (id) => invoke<Snapshot>("finance_issue", { id }),
  docSetStatus: (id, status) => invoke<Snapshot>("finance_set_status", { id, status }),
  docDelete: (id) => invoke<Snapshot>("finance_delete", { id }),
  docFromQuote: (id) => invoke<Snapshot>("finance_invoice_from_quote", { id }),
  docOpen: (id) => invoke("finance_open", { id }),
  docPreview: (id) => invoke<string>("finance_preview", { id }),
  mailAccount: () => invoke<MailAccount | null>("mail_account"),
  mailConnect: (account, password) => invoke<MailAccount>("mail_connect", { account, password }),
  mailDisconnect: () => invoke("mail_disconnect"),
  mailList: (limit) => invoke<MailMessage[]>("mail_list", { limit: limit ?? null }),
  mailSend: (out) => invoke("mail_send", { out }),
  mcpServers: () => invoke<McpServer[]>("mcp_servers"),
  mcpSaveServer: (server, env) => invoke<McpServer[]>("mcp_save_server", { server, env }),
  mcpRemoveServer: (id) => invoke<McpServer[]>("mcp_remove_server", { id }),
  mcpSetMode: (id, tool, mode) => invoke<McpServer[]>("mcp_set_mode", { id, tool, mode }),
  mcpTools: (id) => invoke<McpServer[]>("mcp_tools", { id }),
  mcpCall: (server, tool, args, departmentId) => invoke<string>("mcp_call", { server, tool, args, departmentId: departmentId ?? null }),
  mcpApprove: (id, edited) => invoke<Snapshot>("mcp_approve", { id, edited: edited ?? null }),
  mcpServerStatus: () => invoke<McpServerStatus>("mcp_server_status"),
  mcpServerSet: (on) => invoke<McpServerStatus>("mcp_server_set", { on }),
  mcpClaudeAdd: () => invoke<McpServerStatus>("mcp_claude_add"),
  licenseStatus: () => invoke<LicenseStatus>("license_status"),
  licenseActivate: (key) => invoke<LicenseStatus>("license_activate", { key }),
  licenseRemove: () => invoke<LicenseStatus>("license_remove"),
};

const CATALOG = (catalogFile as { skills: CatalogSkill[] }).skills;

function toInstalled(c: CatalogSkill): InstalledSkill {
  return { id: c.id, title: c.title, description: c.description, department: c.department, version: c.version, sha256: c.sha256, installedAt: Date.now() };
}

export const DESKTOP_ONLY_FEATURE = "This works in the desktop app.";
const DESKTOP_ONLY = "AI providers work in the desktop app, where keys are kept in the system vault.";

const KEY = "nexart-hq:browser-company";

function browserBackend(): Backend {
  const read = (): Snapshot | null => {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Snapshot) : null;
    } catch {
      return null;
    }
  };
  const save = (s: Snapshot) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* private window: keep working in memory for this session */
    }
    return s;
  };
  let memory = read();
  let aiPreview: AiStatus = { freeOnly: true, provider: null, model: null, urls: {}, keys: {}, saver: "balanced", budget: null, storeUrl: null, stopped: false };
  let n = 0;
  const event = (kind: CompanyEvent["kind"], departmentId: CompanyEvent["departmentId"], summary: string): CompanyEvent => ({
    id: `evt-${Date.now()}-${n++}`,
    at: Date.now(),
    kind,
    departmentId,
    summary,
  });

  const need = () => {
    if (!memory) throw new Error("No company is open yet.");
    return memory;
  };
  const update = (state: Snapshot["state"], events: CompanyEvent[]) => {
    const m = need();
    memory = save({ ...m, state, events: [...m.events, ...events] });
    return memory;
  };

  return {
    kind: "browser",
    async load() {
      return memory;
    },
    async create(input) {
      const now = Date.now();
      const approvals: Approval[] = input.approvals.map((a, i) => ({
        ...a,
        id: `apr-${now}-${i}`,
        status: "waiting",
        createdAt: now,
        decidedAt: null,
        file: null,
      }));
      memory = save({
        root: `(browser preview) ${input.name}`,
        brief: input.brief,
        state: {
          profile: input.profile,
          departments: input.departments,
          approvals,
          skills: CATALOG.filter((c) => input.departments.some((d) => d.id === c.department)).map(toInstalled),
        },
        events: [
          event("company_opened", null, `${input.name} opened its doors`),
          ...input.departments.map((d) => event("department_created", d.id, `${d.name} moved in`)),
          ...approvals.map((a) => event("approval_requested", a.departmentId, `${a.title} is ready to check`)),
        ],
      });
      return memory;
    },
    async decide(id, approve, edited) {
      if (!memory) throw new Error("No company is open yet.");
      const a = memory.state.approvals.find((x) => x.id === id);
      if (!a) throw new Error(`No approval with id ${id}`);
      if (a.status !== "waiting") throw new Error(`"${a.title}" was already decided`);
      const updated: Approval = {
        ...a,
        content: edited ?? a.content,
        status: approve ? "approved" : "rejected",
        decidedAt: Date.now(),
        file: approve ? `departments/${a.departmentId}/work/${a.title.toLowerCase().replace(/\W+/g, "-")}.md` : null,
      };
      memory = save({
        ...memory,
        state: { ...memory.state, approvals: memory.state.approvals.map((x) => (x.id === id ? updated : x)) },
        events: [...memory.events, event(approve ? "approval_approved" : "approval_rejected", a.departmentId, `${approve ? "Approved" : "Rejected"}: ${a.title}`)],
      });
      return memory;
    },
    async close() {
      memory = null;
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* nothing stored */
      }
    },
    async reveal() {
      throw new Error("Opening the company folder works in the desktop app.");
    },
    async addDraft(draft) {
      if (!memory) throw new Error("No company is open yet.");
      const floor = memory.state.departments.find((d) => d.id === draft.departmentId);
      if (floor?.paused) throw new Error(`${floor.name} is paused. Resume it to give it work.`);
      const a: Approval = { ...draft, id: `apr-${Date.now()}-${n++}`, status: "waiting", createdAt: Date.now(), decidedAt: null, file: null };
      memory = save({
        ...memory,
        state: { ...memory.state, approvals: [...memory.state.approvals, a] },
        events: [...memory.events, event("approval_requested", a.departmentId, `${a.title} is ready to check`)],
      });
      return memory;
    },
    async aiStatus() {
      return aiPreview;
    },
    async aiSaveSettings(settings) {
      aiPreview = { ...aiPreview, ...settings };
      return aiPreview;
    },
    async aiSetKey() {
      throw new Error(DESKTOP_ONLY);
    },
    async aiForgetKey() {
      return aiPreview;
    },
    async aiModels() {
      throw new Error(DESKTOP_ONLY);
    },
    async aiChat() {
      throw new Error(DESKTOP_ONLY);
    },
    async aiTranscribe() {
      throw new Error(DESKTOP_ONLY);
    },
    async siteRead() {
      throw new Error(DESKTOP_ONLY);
    },
    async companiesList() {
      const m = memory;
      if (!m) return [];
      return [{ root: "preview", name: (m.state.profile as { name?: string }).name ?? "My Company", locked: false, floors: m.state.departments.map((d) => d.id), waiting: m.state.approvals.filter((a) => a.status === "waiting").length, current: true }];
    },
    async companySwitch() {
      throw new Error(DESKTOP_ONLY);
    },
    async companyOpenFolder() {
      throw new Error(DESKTOP_ONLY);
    },
    async companyStamp() {
      return null;
    },
    async seatGet() {
      return null;
    },
    async seatSet() {
      throw new Error(DESKTOP_ONLY);
    },
    async shareSave(name, data) {
      // In a browser the file goes to the usual downloads.
      const a = document.createElement("a");
      a.href = data.startsWith("data:") ? data : `data:application/octet-stream;base64,${data}`;
      a.download = name;
      a.click();
      return name;
    },
    async aiStop() {
      aiPreview = { ...aiPreview, stopped: true };
      return aiPreview;
    },
    async aiResume() {
      aiPreview = { ...aiPreview, stopped: false };
      return aiPreview;
    },
    async addFloor(department) {
      const m = need();
      if (m.state.departments.some((d) => d.id === department.id)) throw new Error(`${department.name} is already open.`);
      const learned = CATALOG.filter((c) => c.department === department.id && !(m.state.skills ?? []).some((s) => s.id === c.id)).map(toInstalled);
      return update({ ...m.state, departments: [...m.state.departments, department], skills: [...(m.state.skills ?? []), ...learned] }, [
        event("department_created", department.id, `${department.name} moved in`),
        ...learned.map((s) => event("skill_installed", s.department, `Learned "${s.title}" (version ${s.version})`)),
      ]);
    },
    async removeFloor(id) {
      const m = need();
      if (id === "board" || id === "ceo") throw new Error("The Board and the CEO floor stay open.");
      if (m.state.approvals.some((a) => a.departmentId === id && a.status === "waiting"))
        throw new Error("This floor still has drafts waiting on the Approvals desk. Decide them first.");
      const d = m.state.departments.find((x) => x.id === id);
      return update({ ...m.state, departments: m.state.departments.filter((x) => x.id !== id) }, [
        event("department_closed", id, `${d?.name ?? id} moved out; its files stay in the folder`),
      ]);
    },
    async updateFloor(id, patch) {
      const m = need();
      if (patch.paused && (id === "board" || id === "ceo")) throw new Error("The Board and the CEO floor cannot be paused.");
      const departments = m.state.departments.map((d) =>
        d.id !== id ? d : { ...d, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), allow: (patch.trust ?? d.trust ?? 1) < 3 ? [] : d.allow },
      );
      const name = departments.find((d) => d.id === id)?.name ?? id;
      return update({ ...m.state, departments }, [event("department_changed", id, `${name} changed`)]);
    },
    async reorderFloors(ids) {
      const m = need();
      const departments = m.state.departments.map((d) => ({ ...d, rank: ids.indexOf(d.id) < 0 ? null : ids.indexOf(d.id) }));
      return update({ ...m.state, departments }, [event("department_changed", null, "The floors were put in a new order")]);
    },
    async allowKind(id, kind, allow) {
      const m = need();
      if (alwaysAsks(kind)) throw new Error("This kind always needs your approval.");
      const d = m.state.departments.find((x) => x.id === id);
      if (allow && (d?.trust ?? 1) < 3) throw new Error("Set this floor to level 3, Act with limits, first.");
      const departments = m.state.departments.map((x) => (x.id !== id ? x : { ...x, allow: [...(x.allow ?? []).filter((k) => k !== kind), ...(allow ? [kind] : [])] }));
      return update({ ...m.state, departments }, [event("department_changed", id, `${d?.name ?? id} ${allow ? "may now file" : "will ask again for"} "${kind}" without asking`)]);
    },
    async setMemory(id, lines) {
      const m = need();
      const clean = lines.map((l) => l.replace(/\n/g, " ").trim()).filter(Boolean);
      memory = save({ ...m, memory: { ...(m.memory ?? {}), [id]: clean }, events: [...m.events, event("memory_changed", id, `Memory now has ${clean.length} line${clean.length === 1 ? "" : "s"}`)] });
      return memory;
    },
    async exportEverything() {
      throw new Error("Exporting works in the desktop app.");
    },
    async deleteEverything(typed) {
      const m = need();
      const name = m.root.replace("(browser preview) ", "");
      if (typed.trim() !== name) throw new Error(`Type the folder name exactly: ${name}`);
      memory = null;
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* nothing stored */
      }
    },
    async updateCompany(profile, brief) {
      const m = need();
      memory = save({ ...m, brief: brief ?? m.brief, state: { ...m.state, profile: profile ?? m.state.profile }, events: [...m.events, event("company_changed", null, "The company answers and brief were updated")] });
      return memory;
    },
    async skillsCatalog() {
      return CATALOG;
    },
    async skillCreate() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async skillInstall(id) {
      const m = need();
      const c = CATALOG.find((x) => x.id === id);
      if (!c) throw new Error(`No skill called ${id} in the catalog.`);
      return update({ ...m.state, skills: [...(m.state.skills ?? []).filter((s) => s.id !== id), toInstalled(c)] }, [
        event("skill_installed", c.department, `Learned "${c.title}" (version ${c.version})`),
      ]);
    },
    async skillRemove(id) {
      const m = need();
      const s = (m.state.skills ?? []).find((x) => x.id === id);
      if (!s) throw new Error("That skill is not installed.");
      return update({ ...m.state, skills: (m.state.skills ?? []).filter((x) => x.id !== id) }, [
        event("skill_removed", s.department, `Put "${s.title}" away`),
      ]);
    },
    async skillRead() {
      return "Skill instructions are read from the company folder in the desktop app.";
    },
    async usage() {
      return { since: Date.now() - 30 * 864e5, calls: 0, cachedCalls: 0, used: 0, baseline: 0, budget: aiPreview.budget, byDepartment: [], byModel: [] };
    },
    async cacheClear() {
      return 0;
    },
    async backups() {
      return [];
    },
    async restore() {
      throw new Error("Backups work in the desktop app.");
    },
    async lockStatus() {
      return { open: !!memory, encrypted: false, unlocked: true, remembered: false, name: null };
    },
    async unlock() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async lockEnable() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async lockDisable() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async lockNow() {},
    async storeCatalog() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async storePreview() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async storeInstall() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async linkPreview() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async linkInstall() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async skillRollback() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async updateCheck() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async updateInstall() {},
    async mediaList() {
      return [];
    },
    async taskSave(task) {
      const m = need();
      if (!task.title.trim()) throw new Error("Give the task a title.");
      const list = [...(m.state.tasks ?? [])];
      const i = list.findIndex((x) => x.id === task.id);
      const doneAt = task.status === "done" ? (task.doneAt ?? Date.now()) : null;
      if (i >= 0) list[i] = { ...task, doneAt };
      else list.push({ ...task, id: `task-${Date.now()}`, createdAt: Date.now(), doneAt });
      return update({ ...m.state, tasks: list }, [event("task_changed", task.departmentId, `Task: ${task.title}`)]);
    },
    async taskDelete(id) {
      const m = need();
      return update({ ...m.state, tasks: (m.state.tasks ?? []).filter((x) => x.id !== id) }, [event("task_changed", null, "Task removed")]);
    },
    async personSave(person) {
      const m = need();
      if (!person.name.trim()) throw new Error("Write a name.");
      const list = [...(m.state.people ?? [])];
      const i = list.findIndex((x) => x.id === person.id);
      if (i >= 0) list[i] = person;
      else list.push({ ...person, id: `person-${Date.now()}`, createdAt: Date.now() });
      return update({ ...m.state, people: list }, [event("person_changed", null, `Contact saved: ${person.name}`)]);
    },
    async personDelete(id) {
      const m = need();
      return update({ ...m.state, people: (m.state.people ?? []).filter((x) => x.id !== id) }, [event("person_changed", null, "Contact removed")]);
    },
    async mediaAdd() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mediaCaption() {
      return [];
    },
    async mediaRemove() {
      return [];
    },
    async socialSave(input) {
      const m = need();
      const posts = [...(m.state.posts ?? [])];
      const i = posts.findIndex((p) => p.id === input.id);
      if (i >= 0) {
        const old = posts[i];
        const changed = old.text !== input.text || JSON.stringify(old.variants) !== JSON.stringify(input.variants) || old.networks.join() !== input.networks.join();
        posts[i] = { ...old, ...input, time: input.time ?? null, status: changed ? "draft" : old.status };
      } else {
        posts.push({ ...input, id: `post-${Date.now()}`, time: input.time ?? null, status: "draft", published: {}, createdAt: Date.now() });
      }
      return update({ ...m.state, posts }, [event("post_saved", "marketing", `Post planned: ${input.title || input.text.slice(0, 40)}`)]);
    },
    async socialDelete(id) {
      const m = need();
      return update({ ...m.state, posts: (m.state.posts ?? []).filter((p) => p.id !== id) }, []);
    },
    async socialApprove(ids) {
      const m = need();
      const posts = (m.state.posts ?? []).map((p) => (ids.includes(p.id) ? { ...p, status: "approved" as const } : p));
      return update({ ...m.state, posts }, [event("post_approved", "marketing", `You approved ${ids.length} posts`)]);
    },
    async socialMarkPublished(id, network) {
      const m = need();
      const posts = (m.state.posts ?? []).map((p) =>
        p.id === id ? { ...p, published: { ...p.published, [network]: { at: Date.now(), how: "assisted" as const, url: null } } } : p,
      );
      return update({ ...m.state, posts }, [event("post_published", "marketing", `Published on ${network} (assisted)`)]);
    },
    async socialPublish() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async socialAccounts() {
      return {};
    },
    async socialConnect() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async socialComments() {
      return { comments: [], notes: [] };
    },
    async socialReply() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async socialResults(id) {
      const post = memory?.state.posts?.find((p) => p.id === id);
      const empty = { likes: null, reposts: null, replies: null, views: null };
      return { metrics: Object.fromEntries(Object.keys(post?.published ?? {}).map((n) => [n, empty])), notes: [] };
    },
    async socialDisconnect() {
      return {};
    },
    async clientsSearch() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async clientsSave(leads) {
      const m = need();
      const list = [...(m.state.leads ?? [])];
      for (const l of leads) if (!list.some((x) => x.id === l.id)) list.push(l);
      return update({ ...m.state, leads: list }, []);
    },
    async clientsUpdate(id, status, notes) {
      const m = need();
      return update({ ...m.state, leads: (m.state.leads ?? []).map((l) => (l.id === id ? { ...l, status, notes, statusAt: l.status === status ? l.statusAt : Date.now() } : l)) }, []);
    },
    async clientsOptOut(id) {
      const m = need();
      return update({ ...m.state, leads: (m.state.leads ?? []).map((l) => (l.id === id ? { ...l, optedOut: true, status: "no" as const } : l)) }, []);
    },
    async billingSave(billing) {
      const m = need();
      return update({ ...m.state, billing }, [event("billing_saved", "finance", "Company details for documents saved")]);
    },
    async docSave(input) {
      const m = need();
      const docs = [...(m.state.docs ?? [])];
      const i = docs.findIndex((d) => d.id === input.id);
      if (i >= 0) {
        if (docs[i].status !== "draft") throw new Error("This document is issued and cannot change. Cancel it and make a new one.");
        docs[i] = { ...docs[i], ...input, id: docs[i].id };
      } else {
        docs.push({ ...input, id: `doc-${Date.now()}`, number: "", status: "draft", createdAt: Date.now(), statusAt: Date.now(), file: null, fromQuote: null });
      }
      return update({ ...m.state, docs }, [event("doc_saved", "finance", `${input.kind === "invoice" ? "Invoice" : "Quote"} draft saved`)]);
    },
    async docIssue(id) {
      const m = need();
      if (!m.state.billing) throw new Error("Add your company details first (Money → Company details).");
      const docs = [...(m.state.docs ?? [])];
      const i = docs.findIndex((d) => d.id === id);
      const today = isoToday();
      const d = docs[i];
      const gap = d.due ? daysBetween(d.issued, d.due) : m.state.billing.dueDays;
      docs[i] = { ...d, number: nextNumber(docs, d.kind, today.slice(0, 4)), issued: today, due: addDays(today, Math.max(0, gap)), status: "sent", statusAt: Date.now() };
      return update({ ...m.state, docs }, [event("doc_issued", "finance", `${docs[i].number} issued (not sent by the app)`)]);
    },
    async docSetStatus(id, status) {
      const m = need();
      const docs = (m.state.docs ?? []).map((d) => {
        if (d.id !== id) return d;
        if (!nextStatuses(d.kind, d.status).includes(status)) throw new Error("That change is not allowed for this document.");
        return { ...d, status, statusAt: Date.now() };
      });
      return update({ ...m.state, docs }, [event("doc_status", "finance", `Document is now ${status}`)]);
    },
    async docDelete(id) {
      const m = need();
      const d = (m.state.docs ?? []).find((x) => x.id === id);
      if (d && d.status !== "draft") throw new Error("Issued documents are kept. Cancel it instead.");
      return update({ ...m.state, docs: (m.state.docs ?? []).filter((x) => x.id !== id) }, []);
    },
    async docFromQuote(id) {
      const m = need();
      const q = (m.state.docs ?? []).find((x) => x.id === id);
      if (!q || q.status !== "accepted") throw new Error("Mark the quote as accepted first.");
      const today = isoToday();
      const inv = { ...q, id: `doc-${Date.now()}`, kind: "invoice" as const, number: "", status: "draft" as const, issued: today, due: addDays(today, m.state.billing?.dueDays ?? 30), createdAt: Date.now(), statusAt: Date.now(), file: null, fromQuote: q.number };
      return update({ ...m.state, docs: [...(m.state.docs ?? []), inv] }, [event("doc_saved", "finance", `Invoice draft made from quote ${q.number}`)]);
    },
    async docOpen() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async docPreview() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mailAccount() {
      return null;
    },
    async mailConnect() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mailDisconnect() {},
    async mailList() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mailSend() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpServers() {
      return [];
    },
    async mcpSaveServer() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpRemoveServer() {
      return [];
    },
    async mcpSetMode() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpTools() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpCall() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpApprove() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpServerStatus() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpServerSet() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async mcpClaudeAdd() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async licenseStatus() {
      return { pro: false, license: null, expired: false, freeDocsPerMonth: 10, freeConnections: 2 };
    },
    async licenseActivate() {
      throw new Error(DESKTOP_ONLY_FEATURE);
    },
    async licenseRemove() {
      return { pro: false, license: null, expired: false, freeDocsPerMonth: 10, freeConnections: 2 };
    },
  };
}

const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const backend: Backend = isDesktop ? desktop : browserBackend();
