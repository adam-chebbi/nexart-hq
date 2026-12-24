import { describe, expect, it } from "vitest";
import { alwaysAsks, buildCustom, draftKind, registerFloors, sortFloors, spec } from "./departments";
import { parseFloor, proposeFloor } from "./floors";
import { contextList, reviewOk, systemPrompt, templateDraft } from "./prompts";
import type { Department, Profile } from "./types";

const profile = { name: "Lumina", language: "en" } as Profile;

describe("floors the owner shapes (PRD D1, 10.2, 10.3, 14)", () => {
  it("keeps the 14.2 list asking at every level", () => {
    expect(alwaysAsks("send:email")).toBe(true);
    expect(alwaysAsks("money")).toBe(true);
    expect(alwaysAsks("tool:shop:delete-order")).toBe(true);
    expect(alwaysAsks(draftKind("marketing", "post-plan"))).toBe(false);
  });

  it("orders the building: Board, CEO, then the owner's order", () => {
    const list = [{ id: "sales" }, { id: "ceo" }, { id: "marketing", rank: 0 }, { id: "board" }] as Department[];
    expect(sortFloors(list).map((d) => d.id)).toEqual(["board", "ceo", "marketing", "sales"]);
  });

  it("builds a custom floor from one sentence, starting at level 1", () => {
    const made = proposeFloor("I need someone to manage our 12 rental flats");
    expect(made.mission).toMatch(/rental flats/);
    const d = buildCustom(made, profile, []);
    expect(d.id.startsWith("custom-")).toBe(true);
    expect(d.id).toMatch(/^[a-z-]+$/);
    expect(d.trust).toBe(1);
    expect(d.charter).toContain("Trust level:** 1");
    registerFloors([d]);
    expect(spec(d.id).name).toBe(made.name);
    expect(buildCustom(made, profile, [d.id]).id).not.toBe(d.id);
  });

  it("reads an AI proposal and refuses junk", () => {
    expect(parseFloor('Sure! {"name":"Rentals","lead":"Rental manager","mission":"Keep flats full","results":["Check-ins"],"needsApproval":"Refunds"}')?.name).toBe("Rentals");
    expect(parseFloor("no json here")).toBeNull();
  });

  it("shows a renamed floor's new name everywhere", () => {
    registerFloors([{ id: "sales", name: "Growth", lead: "Sales agent", charter: "" }]);
    expect(spec("sales").name).toBe("Growth");
    expect(spec("sales").mission).toMatch(/clients/);
    registerFloors([]);
  });
});

describe("what the AI receives (PRD 10.3, K3, A7, D7)", () => {
  const dept: Department = { id: "sales", name: "Sales", lead: "Sales agent", charter: "# Sales", trust: 2 };
  it("sends memory and the trust level", () => {
    const p = systemPrompt("# Brief", dept, { memory: ["Prices include VAT"] });
    expect(p).toContain("Prices include VAT");
    expect(p).toContain("Trust level now: 2");
  });
  it("lists every part that is sent", () => {
    const list = contextList("# Brief", dept, { memory: ["x"] }, "Write an offer");
    expect(list.map((c) => c.what)).toEqual(expect.arrayContaining(["Company Brief (company.md)", "{floor} charter", "Your request"]));
    expect(list.every((c) => c.tokens >= 0)).toBe(true);
  });
  it("makes an honest template when the AI fails", () => {
    const d = templateDraft({ name: "Sales", lead: "Sales agent", results: ["Offers"] }, "Offer for the hotel");
    expect(d).toContain("[");
    expect(d).toContain("could not answer");
  });
  it("reads a clean second opinion", () => {
    expect(reviewOk("OK")).toBe(true);
    expect(reviewOk("- The price is invented")).toBe(false);
  });
});
