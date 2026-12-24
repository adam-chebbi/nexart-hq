import { create } from "zustand";
import { backend, type AiSettings, type AiStatus } from "./backend";
import { registerFloors, sortFloors } from "./domain/departments";
import type { Approval, Department, DepartmentId, NewApproval, NewCompany, Snapshot } from "./domain/types";
import { homeScreen } from "./screens/nav";
import { applyLang, getLang, type Lang } from "./i18n";

export type Screen = "tower" | "today" | "inbox" | "approvals" | "social" | "clients" | "money" | "skills" | "usage" | "files" | "connections" | "settings" | "tasks" | "people";

/** The Ask panel: a request for the company, optionally for one floor. */
export interface AskState {
  text: string;
  departmentId: DepartmentId | null;
}

/**
 * What a floor's agent is doing, derived only from real data (PRD principle 1).
 * "working" is shown only while a real AI request for that floor is in
 * flight; nothing pretends to be busy. "blocked" means its last real request
 * failed (the reason shows in its office); "paused" is the owner's choice.
 */
export type AgentState = "working" | "waiting" | "blocked" | "done" | "resting" | "paused";

interface Store {
  snapshot: Snapshot | null;
  loaded: boolean;
  screen: Screen;
  floor: DepartmentId | null;
  /** Inside a floor (step in) rather than looking at the building. */
  inside: boolean;
  simpleView: boolean;
  /** True right after onboarding, so the building rises once. */
  justOpened: boolean;
  error: string | null;
  ai: AiStatus | null;
  ask: AskState | null;
  /** The floor whose agent is waiting for an AI answer right now. */
  working: DepartmentId | null;
  /** What that agent is doing right now, in the owner's words (for the Tower). */
  workingOn: string | null;
  /** Floors whose last request failed, with the honest reason (PRD T4, D6). */
  blocked: Partial<Record<DepartmentId, string>>;
  setBlocked(id: DepartmentId, reason: string | null): void;
  /** A real handoff between two floors, for the travelling folder (PRD T5). */
  handoff: { from: DepartmentId; to: DepartmentId; at: number } | null;
  /** The guided Tower visit, step by step (PRD N10). Null when not shown. */
  tour: number | null;
  init(): Promise<void>;
  saveAi(settings: Partial<AiSettings>): Promise<void>;
  setAi(ai: AiStatus): void;
  openAsk(ask: AskState | null): void;
  addDraft(draft: NewApproval): Promise<void>;
  create(input: NewCompany): Promise<void>;
  decide(id: string, approve: boolean, edited?: string): Promise<void>;
  closeCompany(): Promise<void>;
  go(screen: Screen): void;
  selectFloor(id: DepartmentId | null, stepIn?: boolean): void;
  stepOut(): void;
  /** The opening animation has played; never replay it. */
  settle(): void;
  setSimpleView(on: boolean): void;
  clearError(): void;
  /** Runs one change through the backend and keeps the new snapshot. */
  apply(change: () => Promise<Snapshot>): Promise<boolean>;
  stopAi(): Promise<void>;
  resumeAi(): Promise<void>;
  /** The floor that just opened, so it rises in once. */
  risen: DepartmentId | null;
  addFloor(dept: Department): Promise<void>;
  lang: Lang;
  setLang(lang: Lang): void;
  /** The open company is encrypted and waits for its password (PRD X9). */
  locked: string | null;
  unlock(password: string, remember: boolean): Promise<boolean>;
  /** The two-minute free AI setup dialog is open. */
  aiSetup: boolean;
  openAiSetup(open: boolean): void;
}

const SIMPLE_KEY = "nexart-hq:simple-view";
const TOURED = "nexart-hq:toured";

function savedSimpleView(): boolean {
  try {
    const saved = localStorage.getItem(SIMPLE_KEY);
    if (saved !== null) return saved === "1";
  } catch {
    /* storage blocked */
  }
  // T8: choose the 2D view automatically where 3D cannot run.
  try {
    const canvas = document.createElement("canvas");
    return !(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return true;
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const useStore = create<Store>((set, get) => ({
  snapshot: null,
  loaded: false,
  screen: "tower",
  floor: null,
  inside: false,
  simpleView: savedSimpleView(),
  justOpened: false,
  error: null,
  ai: null,
  ask: null,
  working: null,
  workingOn: null,
  blocked: {},
  handoff: null,
  tour: null,
  setBlocked(id, reason) {
    const blocked = { ...get().blocked };
    if (reason) blocked[id] = reason;
    else delete blocked[id];
    set({ blocked });
  },
  risen: null,
  lang: getLang(),
  locked: null,
  aiSetup: false,
  openAiSetup: (open) => set({ aiSetup: open }),

  setLang(lang) {
    applyLang(lang);
    set({ lang });
  },
  async unlock(password, remember) {
    try {
      set({ snapshot: await backend.unlock(password, remember), locked: null, error: null });
      return true;
    } catch (e) {
      set({ error: message(e) });
      return false;
    }
  },

  async apply(change) {
    try {
      set({ snapshot: await change() });
      return true;
    } catch (e) {
      set({ error: message(e) });
      return false;
    }
  },
  async stopAi() {
    try {
      set({ ai: await backend.aiStop(), working: null, workingOn: null });
    } catch (e) {
      set({ error: message(e) });
    }
  },
  async resumeAi() {
    try {
      set({ ai: await backend.aiResume() });
    } catch (e) {
      set({ error: message(e) });
    }
  },
  async addFloor(dept) {
    if (await get().apply(() => backend.addFloor(dept))) set({ risen: dept.id, floor: dept.id, screen: "tower" });
  },

  async init() {
    try {
      applyLang(getLang());
      const lock = await backend.lockStatus().catch(() => null);
      const ai = await backend.aiStatus().catch(() => null);
      if (lock?.open && lock.encrypted && !lock.unlocked) {
        set({ ai, locked: lock.name ?? "", loaded: true });
        return;
      }
      const snapshot = await backend.load();
      // The oldest thing we know: starter drafts are made with the company.
      const times = [...(snapshot?.state.approvals ?? []).map((x) => x.createdAt), ...(snapshot?.events ?? []).map((e) => e.at)];
      const first = times.length ? Math.min(...times) : null;
      set({ snapshot, ai, loaded: true, screen: homeScreen(first) });
    } catch (e) {
      set({ loaded: true, error: message(e) });
    }
  },
  async saveAi(patch) {
    const ai = get().ai;
    if (!ai) return;
    const { keys: _keys, stopped: _stopped, ...settings } = ai;
    try {
      set({ ai: await backend.aiSaveSettings({ ...settings, ...patch }) });
    } catch (e) {
      set({ error: message(e) });
    }
  },
  setAi: (ai) => set({ ai }),
  openAsk: (ask) => set({ ask }),
  async addDraft(draft) {
    try {
      set({ snapshot: await backend.addDraft(draft) });
    } catch (e) {
      set({ error: message(e) });
      throw e;
    }
  },
  async create(input) {
    try {
      set({ snapshot: await backend.create(input), screen: "tower", floor: null, inside: false, justOpened: true });
    } catch (e) {
      set({ error: message(e) });
      throw e;
    }
  },
  async decide(id, approve, edited) {
    try {
      const a = get().snapshot?.state.approvals.find((x) => x.id === id);
      // A connected tool call runs first; if it fails, it stays on the desk.
      set({ snapshot: a?.action && approve ? await backend.mcpApprove(id, edited) : await backend.decide(id, approve, edited) });
    } catch (e) {
      set({ error: message(e) });
    }
  },
  async closeCompany() {
    await backend.close();
    set({ snapshot: null, screen: "tower", floor: null, inside: false, justOpened: false });
  },
  go: (screen) => set({ screen, inside: screen === "tower" ? get().inside : false }),
  selectFloor: (floor, stepIn = false) => set({ floor, inside: stepIn && floor !== null, screen: "tower" }),
  stepOut: () => set({ inside: false }),
  // PRD N10: right after the building rises, the 60-second visit starts once.
  settle: () => {
    let toured = false;
    try {
      toured = localStorage.getItem(TOURED) === "1";
      localStorage.setItem(TOURED, "1");
    } catch {
      /* offered again next time */
    }
    set({ justOpened: false, tour: toured ? get().tour : 0 });
  },
  setSimpleView(on) {
    try {
      localStorage.setItem(SIMPLE_KEY, on ? "1" : "0");
    } catch {
      /* not remembered, still applied */
    }
    set({ simpleView: on });
  },
  clearError: () => set({ error: null }),
}));

// Renamed and custom floors read right everywhere, before any screen renders.
useStore.subscribe((s, prev) => {
  if (s.snapshot !== prev.snapshot) registerFloors(s.snapshot?.state.departments ?? []);
});

// Derived data, kept outside the store so it is always computed from the snapshot.

export function floors(s: Snapshot | null): Department[] {
  return s ? sortFloors(s.state.departments) : [];
}

export function approvalsFor(s: Snapshot | null, dept?: DepartmentId): Approval[] {
  if (!s) return [];
  return s.state.approvals.filter((a) => !dept || a.departmentId === dept);
}

export function waiting(s: Snapshot | null, dept?: DepartmentId): Approval[] {
  return approvalsFor(s, dept).filter((a) => a.status === "waiting");
}

export function agentState(s: Snapshot | null, dept: DepartmentId, working: DepartmentId | null = null, blocked: Partial<Record<DepartmentId, string>> = {}): AgentState {
  if (working === dept) return "working";
  const list = approvalsFor(s, dept);
  if (list.some((a) => a.status === "waiting")) return "waiting";
  if (blocked[dept]) return "blocked";
  if (s?.state.departments.find((d) => d.id === dept)?.paused) return "paused";
  if (list.some((a) => a.status === "approved")) return "done";
  return "resting";
}

export function skillsFor(s: Snapshot | null, dept?: DepartmentId) {
  const list = s?.state.skills ?? [];
  return dept ? list.filter((k) => k.department === dept) : list;
}
