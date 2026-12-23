// Builds skills/catalog.json from the SKILL.md files in skills/.
// Each entry pins a version and a SHA-256 checksum (PRD S3). The desktop app
// refuses to install a skill whose file no longer matches its checksum.
// The same safety scan as the app runs here, so a risky skill never ships.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../skills", import.meta.url));

// Keep in sync with RISKS in src-tauri/src/skills.rs.
const RISKS = [
  [/ignore (all |any )?(previous|prior|above) (instructions|rules)/i, "tries to override other instructions"],
  [/(send|share|post|upload) .{0,40}(password|api key|secret|credential|token)s?\b/i, "asks to share secrets"],
  [/(enter|type|give me) .{0,20}(password|card number|cvv)/i, "asks for passwords or card numbers"],
  [/<!--[\s\S]*?-->/, "contains hidden comments"],
  [/\b(curl|wget|powershell|invoke-webrequest)\b/i, "contains commands that reach the network"],
];

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) throw new Error("missing frontmatter");
  const out = {};
  let section = null;
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^(\s*)([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const [, indent, key, raw] = kv;
    const value = raw.replace(/^"(.*)"$/, "$1");
    if (!indent && value === "") section = out[key] = {};
    else if (indent && section) section[key] = value;
    else out[key] = value;
  }
  return out;
}

const entries = [];
for (const id of readdirSync(root).sort()) {
  const file = join(root, id, "SKILL.md");
  try {
    if (!statSync(file).isFile()) continue;
  } catch {
    continue;
  }
  const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const fm = frontmatter(text);
  if (fm.name !== id) throw new Error(`${id}: name must match the folder`);
  const risks = RISKS.filter(([re]) => re.test(text)).map(([, why]) => why);
  if (risks.length) throw new Error(`${id}: ${risks.join(", ")}`);
  entries.push({
    id,
    title: fm.metadata?.title ?? id,
    description: fm.description,
    department: fm.metadata?.department ?? "ceo",
    version: fm.metadata?.version ?? "1.0.0",
    level: fm.metadata?.level ?? "text",
    author: fm.metadata?.author ?? "unknown",
    bytes: Buffer.byteLength(text),
    sha256: createHash("sha256").update(text).digest("hex"),
  });
}

writeFileSync(join(root, "catalog.json"), JSON.stringify({ format: 1, skills: entries }, null, 2) + "\n");
console.log(`skills/catalog.json: ${entries.length} skills`);
