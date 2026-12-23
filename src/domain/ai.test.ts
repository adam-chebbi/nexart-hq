import { describe, expect, it } from "vitest";
import { buildDepartment } from "./departments";
import { emptyProfile } from "./onboarding";
import { draftTitle, routeRequest, systemPrompt } from "./prompts";
import { PROVIDERS, allowedUnderFreeOnly, sortModels } from "./providers";

const open = ["board", "ceo", "finance", "marketing", "support"] as const;

describe("routeRequest", () => {
  it.each([
    ["Prepare an invoice for Hotel Azur", "finance"],
    ["Write three Instagram posts about spring candles", "marketing"],
    ["Reply to the customer who asked about delivery", "support"],
    ["Rédige une facture pour le client", "finance"],
    ["Should I open a second shop?", "ceo"],
  ])("%s → %s", (text, dept) => {
    expect(routeRequest(text, [...open])).toBe(dept);
  });

  it("never routes to a floor that is not open", () => {
    expect(routeRequest("Draft a contract for my supplier", [...open])).toBe("ceo");
  });
});

describe("systemPrompt", () => {
  const p = { ...emptyProfile(), name: "Lumina" };
  const prompt = systemPrompt("# Lumina\nCandles.", buildDepartment("marketing", p));

  it("puts the fixed rules first, then the brief, then the floor", () => {
    expect(prompt.indexOf("Never invent facts")).toBeLessThan(prompt.indexOf("# Lumina"));
    expect(prompt.indexOf("# Lumina")).toBeLessThan(prompt.indexOf("YOUR FLOOR: MARKETING"));
  });

  it("is stable for the same company and floor, so providers can reuse it", () => {
    expect(systemPrompt("# Lumina\nCandles.", buildDepartment("marketing", p))).toBe(prompt);
  });
});

describe("draftTitle", () => {
  it("prefers the answer's first heading", () => {
    expect(draftTitle("write posts", "## Spring posts\n- one")).toBe("Spring posts");
  });
  it("falls back to a shortened request", () => {
    expect(draftTitle("x".repeat(100), "no heading").length).toBeLessThanOrEqual(70);
  });
});

describe("Free only", () => {
  const m = (id: string, free: boolean) => ({ id, name: id, free, contextLength: null });

  it("allows OpenRouter models only when listed at $0", () => {
    expect(allowedUnderFreeOnly("openrouter", m("a/b:free", true))).toBe(true);
    expect(allowedUnderFreeOnly("openrouter", m("openrouter/free", false))).toBe(true);
    expect(allowedUnderFreeOnly("openrouter", m("a/b", false))).toBe(false);
  });

  it("allows free tiers and the user's own router, never paid providers", () => {
    expect(allowedUnderFreeOnly("gemini", m("x", false))).toBe(true);
    expect(allowedUnderFreeOnly("omniroute", m("x", false))).toBe(true);
    expect(allowedUnderFreeOnly("anthropic", m("claude-opus-5-6", false))).toBe(false);
    expect(allowedUnderFreeOnly("openai", m("x", false))).toBe(false);
  });

  it("lists free models first", () => {
    expect(sortModels([m("b", false), m("a", true)])[0].id).toBe("a");
  });

  it("offers Claude, OpenAI, Gemini, OpenRouter and OmniRoute, and no local engine", () => {
    const ids = PROVIDERS.map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(["anthropic", "openai", "gemini", "openrouter", "omniroute"]));
    expect(ids.join(" ")).not.toMatch(/ollama|llama|lmstudio/i);
  });
});
