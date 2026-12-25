// The founder-task test set (PRD K5, K9).
//   node scripts/bench.mjs            token test: fails on a rise above 10%
//   node scripts/bench.mjs update     record new token numbers (explain why in the commit)
//   node scripts/bench.mjs quality    quality guard with a real model (needs BENCH_KEY)
import { spawnSync } from "node:child_process";

const mode = process.argv[2] ?? "tokens";
const env = { ...process.env };
let file = "src/domain/bench.test.ts";
if (mode === "update") env.BENCH_UPDATE = "1";
else if (mode === "quality") {
  if (!env.BENCH_KEY) {
    console.error("Set BENCH_KEY to an API key of an OpenAI-compatible provider (see src/domain/bench.quality.test.ts).");
    process.exit(1);
  }
  file = "src/domain/bench.quality.test.ts";
} else if (mode !== "tokens") {
  console.error(`Unknown mode "${mode}". Use tokens, update or quality.`);
  process.exit(1);
}
const r = spawnSync("pnpm", ["exec", "vitest", "run", file], { stdio: "inherit", env, shell: process.platform === "win32" });
process.exit(r.status ?? 1);
