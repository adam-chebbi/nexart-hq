import { describe, expect, it } from "vitest";
import { parse } from "./Markdown";

describe("parse", () => {
  it("groups lists, quotes and tables, and skips the table separator", () => {
    const blocks = parse("## Title\n\n- a\n- b\n\n> one\n> two\n\n| x | y |\n|---|---|\n| 1 | 2 |");
    expect(blocks.map((b) => b.kind)).toEqual(["h", "ul", "quote", "table"]);
    const table = blocks[3];
    expect(table.kind === "table" && table.rows).toEqual([["x", "y"], ["1", "2"]]);
  });
});
