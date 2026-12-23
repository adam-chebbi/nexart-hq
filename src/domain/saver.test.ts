import { describe, expect, it } from "vitest";
import catalogFile from "../../skills/catalog.json";
import { buildDepartment } from "./departments";
import { emptyProfile } from "./onboarding";
import { estimateTokens, handoffNote, matchSkill, routeAll, systemPrompt } from "./prompts";
import type { CatalogSkill, InstalledSkill } from "./types";

const catalog = (catalogFile as { skills: CatalogSkill[] }).skills;
const installed: InstalledSkill[] = catalog.map((c) => ({ ...c, installedAt: 0 }));
const on = (dept: string) => installed.filter((k) => k.department === dept);

describe("skills in steps", () => {
  it("ships a skill for every working floor", () => {
    for (const d of ["ceo", "finance", "sales", "marketing", "support", "operations", "product", "engineering", "delivery", "legal", "people"]) {
      expect(on(d).length, d).toBeGreaterThan(0);
    }
  });

  it("matches a request to the right skill by its words", () => {
    expect(matchSkill("Draft an invoice for the March order", on("finance"))?.id).toBe("invoice-draft");
    expect(matchSkill("Write a job post for a part-time assistant", on("people"))?.id).toBe("job-post");
    expect(matchSkill("hello", on("finance"))).toBeNull();
  });

  it("sends one line per skill and the full text of only the active one", () => {
    const dept = buildDepartment("finance", { ...emptyProfile(), name: "Lumina" });
    const index = systemPrompt("# Lumina", dept, { skills: on("finance") });
    const full = systemPrompt("# Lumina", dept, { skills: on("finance"), active: { title: "Invoice draft", body: "STEP ONE\nSTEP TWO" } });
    expect(index).toContain("--- SKILLS ON THIS FLOOR ---");
    expect(index).not.toContain("STEP ONE");
    expect(full.endsWith("STEP ONE\nSTEP TWO")).toBe(true);
    // The stable part comes first and does not change between requests.
    expect(full.startsWith(index)).toBe(true);
  });
});

describe("handoffs between floors", () => {
  it("plans several floors only when the request names them", () => {
    const open = ["ceo", "finance", "marketing", "sales"] as const;
    expect(routeAll("Price the new candle and write an instagram post", [...open])).toEqual(["finance", "marketing"]);
    expect(routeAll("What should I do this week?", [...open])).toEqual(["ceo"]);
  });

  it("passes a short note, not the whole answer", () => {
    const answer = `# Price\nSell at 24 TND.\n${"detail ".repeat(400)}\n## Margin\nAbout 60%.`;
    const note = handoffNote("Finance", answer);
    expect(note).toContain("• Price");
    expect(note).toContain("Sell at 24 TND.");
    expect(estimateTokens(note)).toBeLessThan(estimateTokens(answer) / 4);
  });
});
