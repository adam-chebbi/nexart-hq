import { describe, expect, it } from "vitest";
import { briefDue } from "./companion";

const prefs = { brief: true, time: "08:30", keepInTray: true, shortcut: true };

describe("morning brief", () => {
  it("is due after the chosen time, once a day", () => {
    const at = (h: number, m: number) => new Date(2026, 11, 24, h, m);
    expect(briefDue(prefs, at(8, 29), null)).toBe(false);
    expect(briefDue(prefs, at(8, 30), null)).toBe(true);
    expect(briefDue(prefs, at(15, 0), at(9, 0).toDateString())).toBe(false);
    expect(briefDue({ ...prefs, brief: false }, at(9, 0), null)).toBe(false);
  });
});
