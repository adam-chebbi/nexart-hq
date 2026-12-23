// License check (PRD O1, O2). Lists every open-source part the app ships
// with, fails if any license is not on the approved list, and writes
// src/generated/third-party.json for Settings → About.
//
//   node scripts/check-licenses.mjs
//
// Only parts that end up in the app are checked: production npm packages
// and the Rust crates the desktop core is built from.

import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Permissive licenses that allow use in a commercial desktop app.
// MPL-2.0 is file-level copyleft: fine to ship unmodified.
const APPROVED = new Set([
  "MIT",
  "MIT-0",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "Zlib",
  "Unicode-3.0",
  "Unicode-DFS-2016",
  "MPL-2.0",
  "OFL-1.1",
  "CC0-1.0",
  "Unlicense",
  "BSL-1.0",
  "CDLA-Permissive-2.0",
  "BlueOak-1.0.0",
]);

/** "MIT OR Apache-2.0", "(MIT AND Zlib)", "MIT/Apache-2.0": approved if one OR branch is fully approved. */
export function approved(expr) {
  if (!expr) return false;
  const text = expr.replace(/[()]/g, "").replace(/\//g, " OR ").trim();
  return text.split(/\s+OR\s+/).some((branch) => branch.split(/\s+AND\s+/).every((l) => APPROVED.has(l.trim())));
}

// The arguments are fixed strings in this file, never user input.
function run(cmd, args, cwd) {
  return execSync([cmd, ...args].join(" "), { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

const npm = [];
const byLicense = JSON.parse(run("pnpm", ["licenses", "list", "--prod", "--json"], root));
for (const [license, pkgs] of Object.entries(byLicense)) {
  for (const p of pkgs) for (const version of p.versions) npm.push({ name: p.name, version, license: p.license ?? license });
}

// Offline first (fast, no network); a fresh machine may lack crates for other
// platforms, so fall back to fetching them.
const metaArgs = ["metadata", "--format-version", "1", "--locked"];
let metaText;
try {
  metaText = run("cargo", [...metaArgs, "--offline"], join(root, "src-tauri"));
} catch {
  metaText = run("cargo", metaArgs, join(root, "src-tauri"));
}
const meta = JSON.parse(metaText);
// Only crates reachable from our package through normal (non-dev) dependencies.
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
const self = meta.packages.find((p) => p.name === "nexart-hq");
const keep = new Set();
const queue = [self.id];
while (queue.length) {
  const id = queue.pop();
  if (keep.has(id)) continue;
  keep.add(id);
  for (const d of nodes.get(id)?.deps ?? []) {
    if (d.dep_kinds.some((k) => k.kind === null)) queue.push(d.pkg);
  }
}
const rust = meta.packages
  .filter((p) => keep.has(p.id) && p.id !== self.id)
  .map((p) => ({ name: p.name, version: p.version, license: p.license ?? (p.license_file ? `see ${p.license_file}` : "") }));

const sort = (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version);
npm.sort(sort);
rust.sort(sort);

const bad = [...npm.map((p) => ({ ...p, from: "npm" })), ...rust.map((p) => ({ ...p, from: "crate" }))].filter((p) => !approved(p.license));
const out = join(root, "src", "generated", "third-party.json");
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify({ generated: new Date().toISOString().slice(0, 10), npm, rust }, null, 1)}\n`);

console.log(`Checked ${npm.length} npm packages and ${rust.length} crates → src/generated/third-party.json`);
if (bad.length) {
  console.error(`\n${bad.length} not on the approved list:`);
  for (const p of bad) console.error(`  ${p.from} ${p.name}@${p.version}: ${p.license || "(no license field)"}`);
  process.exit(1);
}
