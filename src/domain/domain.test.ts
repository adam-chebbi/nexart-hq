import { describe, expect, it } from "vitest";
import { adaptiveQuestions, detectPack, emptyProfile, suggestFloors, suggestNames } from "./onboarding";
import { companyBrief, planCompany } from "./starter";
import type { Profile } from "./types";

const candles: Profile = {
  ...emptyProfile(),
  sentence: "I sell handmade candles on Instagram.",
  name: "Lumina Candles",
  stage: "started",
  team: "solo",
  timeEaters: ["customers", "content"],
  pack: "shop-online",
};

describe("detectPack", () => {
  it.each([
    ["I sell handmade candles on Instagram.", "shop-online"],
    ["We run a small bakery in Lyon", "shop-local"],
    ["My hair salon in Tunis", "beauty"],
    ["I'm a freelance designer", "freelancer"],
    ["A SaaS for dentists", "software"],
    ["Je gère une agence de communication", "agency"],
    ["I manage 12 rental flats", "custom"],
  ])("%s → %s", (sentence, pack) => {
    expect(detectPack(sentence)).toBe(pack);
  });
});

describe("suggestFloors", () => {
  it("opens Board and CEO plus floors from the time-eaters first", () => {
    expect(suggestFloors(candles)).toEqual(["board", "ceo", "support", "marketing", "finance"]);
  });

  it("never opens more than five floors (three or four working ones)", () => {
    const busy = { ...candles, timeEaters: ["customers", "clients", "content", "admin", "building"] } as Profile;
    expect(suggestFloors(busy)).toHaveLength(5);
  });
});

describe("adaptiveQuestions", () => {
  it("never asks what is already known", () => {
    const answered = { ...candles, details: { orders_from: "My own website" } };
    expect(adaptiveQuestions(answered).map((q) => q.id)).not.toContain("orders_from");
  });

  it("asks idea-stage founders what they tried", () => {
    expect(adaptiveQuestions({ ...candles, stage: "idea" })[0].id).toBe("tried_so_far");
  });
});

describe("planCompany", () => {
  const plan = planCompany(candles);

  it("produces the plan plus three pieces of work", () => {
    expect(plan.approvals.map((a) => a.title)).toEqual([
      "Your first-week plan",
      "Customer reply templates",
      "A week of post ideas",
      "Price calculation worksheet",
    ]);
  });

  it("orders floors with Board on top", () => {
    expect(plan.departments.map((d) => d.id)).toEqual(["board", "ceo", "finance", "marketing", "support"]);
  });

  it("keeps the Company Brief short (about 400 tokens, ~4 chars each)", () => {
    expect(companyBrief(candles, suggestFloors(candles)).length).toBeLessThan(2000);
  });

  it("uses the chosen currency in the price worksheet", () => {
    const tnd = planCompany({ ...candles, currency: "TND" });
    expect(tnd.approvals.find((a) => a.departmentId === "finance")?.content).toContain("TND");
  });
});

describe("suggestNames", () => {
  it("builds names from the user's own words", () => {
    expect(suggestNames("I sell handmade candles")[0]).toBe("Candles House");
  });
  it("still helps with an empty sentence", () => {
    expect(suggestNames("")).toHaveLength(3);
  });
});
