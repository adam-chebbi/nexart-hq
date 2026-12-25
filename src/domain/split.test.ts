import { afterEach, describe, expect, it, vi } from "vitest";
import { fallbackSplit, parseSplit, partRequest, planMarkdown, splitPrompt } from "./split";
import { clearJob, loadJob, remaining, saveJob, spent, type SavedJob, type Step } from "./job";
import type { DepartmentId } from "./types";

// The tests run in Node: a small in-memory stand-in for browser storage.
const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
});

const ids: DepartmentId[] = ["marketing", "finance", "sales"];

describe("CEO split (D2)", () => {
  it("reads a plan, keeps known floors once, ignores the rest", () => {
    const text = 'Here is the plan:\n[{"floor":"marketing","part":"Write the announcement"},{"floor":"finance","part":"Check the new price"},{"floor":"marketing","part":"again"},{"floor":"legal","part":"x"},{"floor":"sales","part":""}]';
    expect(parseSplit(text, ids)).toEqual([
      { floor: "marketing", part: "Write the announcement" },
      { floor: "finance", part: "Check the new price" },
    ]);
  });
  it("returns null for answers that are not a plan", () => {
    expect(parseSplit("I think marketing should do it.", ids)).toBeNull();
    expect(parseSplit("[not json]", ids)).toBeNull();
    expect(parseSplit('[{"floor":"legal","part":"x"}]', ids)).toBeNull();
  });
  it("caps the plan at four parts", () => {
    const many: DepartmentId[] = ["marketing", "finance", "sales", "support", "people"];
    const text = JSON.stringify(many.map((floor) => ({ floor, part: "p" })));
    expect(parseSplit(text, many)).toHaveLength(4);
  });
  it("falls back to the routed floors, never the CEO or Board", () => {
    expect(fallbackSplit("Launch", ["ceo", "marketing", "board", "finance"])).toEqual([
      { floor: "marketing", part: "Launch" },
      { floor: "finance", part: "Launch" },
    ]);
  });
  it("tells each floor its part and the whole request", () => {
    expect(partRequest("Write the post", "Launch the spring range")).toContain('"Launch the spring range"');
    expect(splitPrompt([{ id: "marketing", name: "Marketing", mission: "Posts." }])).toContain("- marketing: Marketing. Posts.");
    expect(planMarkdown([{ floor: "marketing", part: "Post" }], () => "Marketing")).toBe("1. **Marketing**: Post");
  });
});

describe("resumable requests (D4)", () => {
  afterEach(() => clearJob("Test Co"));
  const step = (tokens: number, cached = false): Step => ({
    dept: "marketing",
    skill: null,
    skillId: null,
    reply: { text: "x", provider: "openrouter", model: "m", inputTokens: tokens, outputTokens: 10, cached },
    text: "x",
    used: [],
    waiting: null,
    review: null,
    role: "work",
    fallback: null,
  });
  const job: SavedJob = { v: 1, text: "Launch", mode: "work", split: false, review: false, cap: null, jobs: [{ dept: "marketing", role: "work" }, { dept: "finance", role: "work" }], done: [], finished: false, at: 1 };

  it("saves, loads and clears a job per company", () => {
    saveJob("Test Co", { ...job, done: [step(100)] });
    const back = loadJob("Test Co");
    expect(back?.done).toHaveLength(1);
    expect(remaining(back!)).toEqual([{ dept: "finance", role: "work" }]);
    expect(loadJob("Other Co")).toBeNull();
    clearJob("Test Co");
    expect(loadJob("Test Co")).toBeNull();
  });
  it("ignores unreadable saved jobs", () => {
    localStorage.setItem("nexart-hq:job:Test Co", "{broken");
    expect(loadJob("Test Co")).toBeNull();
  });
  it("counts spent tokens, saved copies free", () => {
    expect(spent([step(100), step(50, true)])).toBe(110);
  });
});
