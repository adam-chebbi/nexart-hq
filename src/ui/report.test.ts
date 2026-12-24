import { describe, expect, it } from "vitest";
import { scrub } from "./report";

describe("crash reports", () => {
  it("removes names, emails, keys and company folders", () => {
    const out = scrub("C:\\Users\\sara\\Documents\\Nexart HQ\\Lumina Candles\\x /Users/karim/a mail me@shop.tn key sk-or-v1-abcdef123456 ghp_abcdefghijklmnopqrstuvwxyz");
    expect(out).not.toMatch(/sara|karim|me@shop|abcdef123456|ghp_abc|Lumina/);
  });
});
