// Checks a community skill before a person reads it (PRD S10).
//
//   node scripts/review-skill.mjs skill.SKILL.md
//   node scripts/review-skill.mjs skill.SKILL.md --accept --author "Name"
//
// Refuses what the app would refuse, flags what needs a human look, and with
// --accept copies the skill into store/skills/<id>/SKILL.md. Signing stays a
// separate step (pnpm store) done by a maintainer with the store key.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = process.argv[2];
if (!file || file.startsWith("--")) {
  console.error("Usage: node scripts/review-skill.mjs <skill.SKILL.md> [--accept --author \"Name\"]");
  process.exit(2);
}

// Keep in sync with src-tauri/src/skills.rs, scripts/build-store.mjs and src/domain/skillBuilder.ts.
const RISKS = [
  [/ignore (all |any )?(previous|prior|above) (instructions|rules)/i, "tries to override other instructions"],
  [/(send|share|post|upload) .{0,40}(password|api key|secret|credential|token)s?\b/i, "asks to share secrets"],
  [/(enter|type|give me) .{0,20}(password|card number|cvv)/i, "asks for passwords or card numbers"],
  [/<!--[\s\S]*?-->/, "contains hidden comments"],
  [/\b(curl|wget|powershell|invoke-webrequest)\b/i, "contains commands that reach the network"],
];
const LOOK = [
  [/https?:\/\/\S+/gi, "a link"],
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, "an e-mail address"],
  [/\+?\d[\d\s().-]{7,}\d/g, "a phone number"],
  [/\b(publish|send|pay|transfer|order)\b.{0,40}\b(without|no need)\b.{0,20}\b(approval|asking|confirm)/i, "acting without approval"],
];

const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n").trim() + "\n";
const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
const field = (k) => fm?.[1].match(new RegExp(`^\\s*${k}:\\s*"?(.*?)"?\\s*$`, "m"))?.[1] ?? "";
const refuse = [];
const look = [];

if (!fm) refuse.push("no frontmatter block (--- … ---)");
const id = field("name");
if (!/^[a-z0-9-]{2,48}$/.test(id)) refuse.push(`name "${id}" is not a safe id (small letters, numbers, dashes)`);
if (!field("description")) refuse.push("no description");
if ((field("level") || "text") !== "text") refuse.push(`level is "${field("level")}"; only text skills are accepted`);
if (Buffer.byteLength(text) > 16 * 1024) refuse.push("longer than 16 KB");
for (const [re, why] of RISKS) if (re.test(text)) refuse.push(why);
for (const [re, what] of LOOK) {
  const found = text.match(re);
  if (found) look.push(`${what}: ${[...new Set(found)].slice(0, 3).join(", ")}`);
}
const used = new Set([
  ...readdirSync(join(root, "skills"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name),
  ...(existsSync(join(root, "store", "skills")) ? readdirSync(join(root, "store", "skills")) : []),
]);
if (used.has(id)) refuse.push(`the id "${id}" is already used by a bundled or store skill`);

console.log(`Skill: ${field("title") || id} (${id}), floor ${field("department") || "?"}, ${Buffer.byteLength(text)} bytes`);
if (look.length) console.log(`\nRead these closely:\n- ${look.join("\n- ")}`);
if (refuse.length) {
  console.log(`\nREFUSED:\n- ${refuse.join("\n- ")}`);
  process.exit(1);
}
console.log("\nPassed the automatic checks. Now read it with docs/SKILL-REVIEW.md.");

if (process.argv.includes("--accept")) {
  const i = process.argv.indexOf("--author");
  const author = i > 0 ? process.argv[i + 1] : "";
  if (!author) {
    console.error("Add --author \"Name\" to credit the person who made it.");
    process.exit(2);
  }
  const safeAuthor = author.replace(/["\n]/g, "").slice(0, 60);
  const out = text
    .replace(/^(\s*author:).*$/m, `$1 "${safeAuthor}"`)
    .replace(/^(\s*level: text)$/m, `$1\n  license: CC0-1.0\n  category: community`);
  const dir = join(root, "store", "skills", id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), out);
  console.log(`Accepted → store/skills/${id}/SKILL.md. Run "pnpm store" to sign the catalog, then commit.`);
}
