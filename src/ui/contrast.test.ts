import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The design kit promises WCAG AA (4.5:1) for text. This reads the real
// tokens from the CSS, so a color change that breaks contrast fails here.

const css = readFileSync(fileURLToPath(new URL("./theme.css", import.meta.url)), "utf8") + readFileSync(fileURLToPath(new URL("./kit.css", import.meta.url)), "utf8");

function block(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = new RegExp(`${selector.replace(/[[\]"()]/g, "\\$&")}\\s*\\{([^}]*)\\}`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) for (const [, k, v] of m[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[k] = v.trim();
  return out;
}

const dark = block(":root");
const light = { ...dark, ...block(':root[data-theme="light"]') };

function hex(tokens: Record<string, string>, name: string): string {
  let v = tokens[name];
  for (let i = 0; i < 5 && v?.startsWith("var("); i++) v = tokens[v.slice(4, -1)];
  if (!v || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`${name} is not a plain color: ${v}`);
  return v;
}

function lum(h: string): number {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

describe("contrast (WCAG AA)", () => {
  for (const [theme, tk] of [
    ["dark", dark],
    ["light", light],
  ] as const) {
    for (const surface of ["--bg", "--panel", "--raised"]) {
      it(`${theme}: text and muted text on ${surface}`, () => {
        expect(ratio(hex(tk, "--text"), hex(tk, surface))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(hex(tk, "--muted"), hex(tk, surface))).toBeGreaterThanOrEqual(4.5);
      });
      it(`${theme}: sunrise text on ${surface}`, () => {
        expect(ratio(hex(tk, "--sunrise-text"), hex(tk, surface))).toBeGreaterThanOrEqual(4.5);
      });
    }
    it(`${theme}: counts on sunrise`, () => {
      expect(ratio(hex(tk, "--on-sunrise"), hex(tk, "--sunrise"))).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("white on the brand orange is not enough for small text", () => {
    expect(ratio("#ffffff", "#ec6b2d")).toBeLessThan(4.5);
  });
});
