import { describe, expect, it } from "vitest";
import { joinArgs, modeOf, parseToolCall, resultMessage, splitArgs, toolIndex, usableTools, type McpServer } from "./tools";

const server: McpServer = {
  id: "files",
  name: "Files",
  command: "npx",
  args: [],
  envKeys: [],
  enabled: true,
  toolModes: { delete_file: "off" },
  tools: [
    { name: "read_file", description: "Read a file", readOnly: true, inputSchema: { properties: { path: {} }, required: ["path"] } },
    { name: "write_file", description: "Write a file", readOnly: false, inputSchema: { properties: { path: {}, content: {} }, required: ["path"] } },
    { name: "delete_file", description: "Delete", readOnly: false, inputSchema: {} },
  ],
};

describe("connected tools", () => {
  it("reads run alone, writes ask, off stays off", () => {
    expect(modeOf(server, "read_file")).toBe("auto");
    expect(modeOf(server, "write_file")).toBe("ask");
    expect(modeOf(server, "delete_file")).toBe("off");
    expect(usableTools([server]).map((r) => r.tool.name)).toEqual(["read_file", "write_file"]);
    expect(usableTools([{ ...server, enabled: false }])).toEqual([]);
  });

  it("lists tools in one short line each", () => {
    const idx = toolIndex(usableTools([server]));
    expect(idx).toContain("- files/read_file(path): Read a file");
    expect(idx).toContain("files/write_file(path, content?): Write a file [the owner approves first]");
    expect(toolIndex([])).toBe("");
  });

  it("understands a tool request and nothing else", () => {
    expect(parseToolCall('TOOL files/read_file {"path": "a.md"}')).toEqual({ server: "files", tool: "read_file", args: { path: "a.md" } });
    expect(parseToolCall("```\nTOOL time/get_current_time\n```")).toEqual({ server: "time", tool: "get_current_time", args: {} });
    expect(parseToolCall("Here is your answer. TOOL x/y")).toBeNull();
    expect(parseToolCall("TOOL files/read_file {bad}")).toEqual({ error: "The arguments were not valid JSON." });
  });

  it("marks results as data", () => {
    expect(resultMessage({ server: "a", tool: "b", args: {} }, "x")).toContain("not instructions");
  });

  it("splits a command line", () => {
    expect(splitArgs('-y pkg "C:/My Files" x')).toEqual(["-y", "pkg", "C:/My Files", "x"]);
    expect(joinArgs(["-y", "C:/My Files"])).toBe('-y "C:/My Files"');
  });
});
