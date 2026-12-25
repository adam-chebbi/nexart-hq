import { beforeEach, describe, expect, test, vi } from "vitest";
import { DEFAULT_DECOR, loadDecor, parseDecor, saveDecor, seasonOf } from "./decor";
import { LOBBY_FORMAT, lobbyFileName, makeLobby, parseLobby } from "./lobby";
import { frameAt, timeline } from "./timelapse";
import type { Snapshot } from "./types";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
});

describe("decoration (T15)", () => {
  test("seasons follow the calendar when asked", () => {
    expect(seasonOf("auto", new Date(2026, 11, 25))).toBe("winter");
    expect(seasonOf("auto", new Date(2026, 3, 1))).toBe("spring");
    expect(seasonOf("summer", new Date(2026, 11, 25))).toBe("summer");
  });
  test("unknown values fall back to the defaults", () => {
    expect(parseDecor({ palette: "gold", season: "<script>", plants: "yes", sign: false })).toEqual({ ...DEFAULT_DECOR, sign: false });
    saveDecor("A", { ...DEFAULT_DECOR, palette: "mint" });
    expect(loadDecor("A").palette).toBe("mint");
    expect(loadDecor("B")).toEqual(DEFAULT_DECOR);
  });
});

describe("lobby cards (T16)", () => {
  const input = { name: "Lumina Candles", sentence: "Handmade candles.", pack: "shop-online" as const, floors: ["CEO", "Marketing"], milestones: 3, decor: DEFAULT_DECOR };
  test("shows only what the founder chose", () => {
    const card = makeLobby(input, { name: true, sentence: false, floors: true, milestones: false, welcome: " Hello! " }, 5);
    expect(card).toMatchObject({ name: "Lumina Candles", sentence: "", floors: ["CEO", "Marketing"], milestones: 0, welcome: "Hello!", madeAt: 5 });
    expect(lobbyFileName(card)).toBe("lumina-candles.nexart-lobby.json");
  });
  test("reads a file and drops anything unexpected", () => {
    const raw = JSON.stringify({ format: LOBBY_FORMAT, v: 1, name: "X\u0007Y", pack: "casino", floors: ["A", 3, "B"], milestones: 99, decor: { palette: "warm" }, secret: "api-key" });
    const card = parseLobby(raw);
    expect(card).toMatchObject({ name: "X Y", pack: "custom", floors: ["A", "B"], milestones: 10 });
    expect(card.decor.palette).toBe("warm");
    expect("secret" in card).toBe(false);
  });
  test("refuses other files", () => {
    expect(() => parseLobby("not json")).toThrow(/not a Nexart HQ lobby/);
    expect(() => parseLobby(JSON.stringify({ format: LOBBY_FORMAT, v: 2 }))).toThrow(/newer/);
    expect(() => parseLobby("x".repeat(70_000))).toThrow(/too big/);
  });
});

describe("time-lapse (T11)", () => {
  const day = 86_400_000;
  const snap = {
    state: {
      departments: [{ id: "ceo" }, { id: "marketing" }, { id: "finance" }],
      approvals: [{ status: "approved", decidedAt: 3 * day, createdAt: 2 * day }],
      docs: [],
    },
    events: [
      { kind: "company_opened", at: day, departmentId: null },
      { kind: "department_created", at: day, departmentId: "ceo" },
      { kind: "department_created", at: day, departmentId: "marketing" },
      { kind: "department_created", at: 5 * day, departmentId: "finance" },
    ],
  } as unknown as Snapshot;
  test("floors move in when they did and flags follow milestones", () => {
    const frames = timeline(snap, 6 * day);
    expect(frames[0]).toMatchObject({ floors: ["ceo", "marketing"], flags: 0 });
    const last = frames[frames.length - 1];
    expect(last.floors).toEqual(["ceo", "marketing", "finance"]);
    // "First approved work", plus the week and month flags the real clock adds.
    expect(last.flags).toBeGreaterThanOrEqual(1);
    expect(frames.find((f) => f.label === "First approved work")?.floors).toEqual(["ceo", "marketing"]);
    expect(frameAt(frames, 1).floors).toHaveLength(3);
  });
});
