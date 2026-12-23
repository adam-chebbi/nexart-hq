// One door to the company data. In the desktop app every call goes to the
// Rust core, which owns the files and the event log. In a plain browser
// (`pnpm dev`, for interface work only) a small local copy follows the same
// rules so the screens can be developed without the desktop shell.

import { invoke } from "@tauri-apps/api/core";
import type { Approval, CompanyEvent, NewCompany, Snapshot } from "../domain/types";

export interface Backend {
  readonly kind: "desktop" | "browser";
  load(): Promise<Snapshot | null>;
  create(input: NewCompany): Promise<Snapshot>;
  decide(id: string, approve: boolean, edited?: string): Promise<Snapshot>;
  close(): Promise<void>;
  reveal(relative?: string): Promise<void>;
}

const desktop: Backend = {
  kind: "desktop",
  load: () => invoke<Snapshot | null>("load_company"),
  create: (input) => invoke<Snapshot>("create_company", { input }),
  decide: (id, approve, edited) => invoke<Snapshot>("decide_approval", { id, approve, edited: edited ?? null }),
  close: () => invoke("close_company"),
  reveal: (relative) => invoke("reveal", { relative: relative ?? null }),
};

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
  };
}

const isDesktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export const backend: Backend = isDesktop ? desktop : browserBackend();
