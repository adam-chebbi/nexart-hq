// One door to the company data. In the desktop app every call goes to the
// Rust core, which owns the files and the event log. In a plain browser
// (`pnpm dev`, for interface work only) a small local copy follows the same
// rules so the screens can be developed without the desktop shell.

import { invoke } from "@tauri-apps/api/core";
import type { ModelInfo, ProviderId } from "../domain/providers";
import type { Approval, CompanyEvent, DepartmentId, NewApproval, NewCompany, Snapshot } from "../domain/types";

/** AI settings without secrets, plus which providers have a key in the vault. */
export interface AiStatus {
  freeOnly: boolean;
  provider: ProviderId | null;
  model: string | null;
  urls: Partial<Record<ProviderId, string>>;
  keys: Partial<Record<ProviderId, boolean>>;
}

export type AiSettings = Omit<AiStatus, "keys">;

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
  aiChat(request: { provider: ProviderId; model: string; system: string; messages: ChatMessage[] }, departmentId?: DepartmentId): Promise<ChatReply>;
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
  aiChat: (request, departmentId) => invoke<ChatReply>("ai_chat", { request, departmentId: departmentId ?? null }),
};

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
  let aiPreview: AiStatus = { freeOnly: true, provider: null, model: null, urls: {}, keys: {} };
  let n = 0;
  const event = (kind: CompanyEvent["kind"], departmentId: CompanyEvent["departmentId"], summary: string): CompanyEvent => ({
    id: `evt-${Date.now()}-${n++}`,
    at: Date.now(),
    kind,
    departmentId,
    summary,
  });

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
        state: { profile: input.profile, departments: input.departments, approvals },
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
  };
}

const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const backend: Backend = isDesktop ? desktop : browserBackend();
