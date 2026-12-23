import { create } from "zustand";
import { backend } from "./backend";
import { sortFloors } from "./domain/departments";
import type { Approval, Department, DepartmentId, NewCompany, Snapshot } from "./domain/types";

export type Screen = "tower" | "today" | "approvals" | "files";

/**
 * What a floor's agent is doing, derived only from real data (PRD principle 1).
 * "working" and "blocked" exist in the design (T4) but appear only once the
 * AI engine runs tasks; until then nothing pretends to be busy.
 */
export type AgentState = "waiting" | "done" | "resting";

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
  init(): Promise<void>;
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
}

const SIMPLE_KEY = "nexart-hq:simple-view";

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

  async init() {
    try {
      set({ snapshot: await backend.load(), loaded: true });
    } catch (e) {
      set({ loaded: true, error: message(e) });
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
      set({ snapshot: await backend.decide(id, approve, edited) });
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
  settle: () => set({ justOpened: false }),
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

export function agentState(s: Snapshot | null, dept: DepartmentId): AgentState {
  const list = approvalsFor(s, dept);
  if (list.some((a) => a.status === "waiting")) return "waiting";
  if (list.some((a) => a.status === "approved")) return "done";
  return "resting";
}
