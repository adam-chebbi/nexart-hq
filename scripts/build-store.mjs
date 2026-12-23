// Builds and signs the Skill Store catalog (PRD 12.4, S3).
//
//   node scripts/build-store.mjs            build store/catalog.json and sign it
//   node scripts/build-store.mjs --check    only check that the signature matches
//
// The private key lives outside the repository, in
// ~/.nexart-hq/store-signing-key.pem (or the file named by
// NEXART_STORE_KEY). It is created on the first run. Keep a safe copy:
// without it, new catalogs cannot be signed for apps already installed.
// The public key is written to src-tauri/store-public-key.txt and built
// into the app.

import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const store = join(root, "store");
const pubFile = join(root, "src-tauri", "store-public-key.txt");

// Keep in sync with RISKS in scripts/build-skills.mjs and src-tauri/src/skills.rs.
const RISKS = [
  /ignore (all |any )?(previous|prior|above) (instructions|rules)/i,
  /(send|share|post|upload) .{0,40}(password|api key|secret|credential|token)s?\b/i,
  /(enter|type|give me) .{0,20}(password|card number|cvv)/i,
  /<!--[\s\S]*?-->/,
  /\b(curl|wget|powershell|invoke-webrequest)\b/i,
];

const rawPublic = (key) => createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32).toString("base64");

if (process.argv.includes("--check")) {
  const body = readFileSync(join(store, "catalog.json"));
  const sig = Buffer.from(readFileSync(join(store, "catalog.json.sig"), "utf8").trim(), "base64");
  const raw = Buffer.from(readFileSync(pubFile, "utf8").trim(), "base64");
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]);
  const ok = verify(null, body, createPublicKey({ key: spki, format: "der", type: "spki" }), sig);
  console.log(ok ? "Store catalog signature: OK" : "Store catalog signature: DOES NOT MATCH");
  let filesOk = true;
  for (const s of JSON.parse(body.toString("utf8")).skills) {
    const text = readFileSync(join(store, s.path));
    if (createHash("sha256").update(text).digest("hex") !== s.sha256) {
      console.log(`${s.path}: changed since the catalog was signed. Run pnpm store.`);
      filesOk = false;
    }
  }
  process.exit(ok && filesOk ? 0 : 1);
}

const keyFile = process.env.NEXART_STORE_KEY ?? join(homedir(), ".nexart-hq", "store-signing-key.pem");
if (!existsSync(keyFile)) {
  mkdirSync(dirname(keyFile), { recursive: true });
  const { privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(keyFile, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  console.log(`New signing key created at ${keyFile}. Keep a safe copy of it.`);
}
const privateKey = createPrivateKey(readFileSync(keyFile));
writeFileSync(pubFile, `${rawPublic(privateKey)}\n`);

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const out = { metadata: {} };
  let inMeta = false;
  for (const line of m[1].split("\n")) {
    if (/^metadata:\s*$/.test(line)) {
      inMeta = true;
      continue;
    }
    const kv = line.match(/^(\s*)([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const value = kv[3].replace(/^"(.*)"$/, "$1");
    if (inMeta && kv[1].length) out.metadata[kv[2]] = value;
    else {
      inMeta = false;
      out[kv[2]] = value;
    }
  }
  return out;
}

const skills = [];
const problems = [];
for (const id of readdirSync(join(store, "skills")).sort()) {
  const path = `skills/${id}/SKILL.md`;
  const text = readFileSync(join(store, path), "utf8").replace(/\r\n/g, "\n");
  const fm = frontmatter(text);
  if (!fm || fm.name !== id) problems.push(`${id}: frontmatter name must be "${id}"`);
  for (const r of RISKS) if (r.test(text)) problems.push(`${id}: matches ${r}`);
  const meta = fm?.metadata ?? {};
  skills.push({
    id,
    title: meta.title ?? id,
    description: fm?.description ?? "",
    department: meta.department ?? "ceo",
    version: meta.version ?? "1.0.0",
    level: meta.level ?? "text",
    author: meta.author ?? "unknown",
    license: meta.license ?? "",
    category: meta.category ?? "",
    changes: meta.changes ?? "First version.",
    bytes: Buffer.byteLength(text),
    sha256: createHash("sha256").update(text).digest("hex"),
    path,
  });
}
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}

const body = `${JSON.stringify({ format: 1, name: "Nexart HQ Skill Store", updated: new Date().toISOString().slice(0, 10), skills }, null, 2)}\n`;
writeFileSync(join(store, "catalog.json"), body);
writeFileSync(join(store, "catalog.json.sig"), `${sign(null, Buffer.from(body), privateKey).toString("base64")}\n`);
console.log(`Signed ${skills.length} store skills → store/catalog.json`);
