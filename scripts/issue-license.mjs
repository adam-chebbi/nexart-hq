#!/usr/bin/env node
// Issues a Nexart HQ Pro license key after a sale on Gumroad or Contra.
// Offline: no server checks the key; the app verifies the signature.
//
//   node scripts/issue-license.mjs --name "Sara Ben Ali" --order GUM-1234 --plan year
//   node scripts/issue-license.mjs --name "..." --order "..." --plan lifetime
//
// The private key lives outside the repository, in
// ~/.nexart-hq/license-signing-key.pem (or NEXART_LICENSE_KEY_FILE).
// The first run creates it and writes the public key to
// src-tauri/license-public-key.txt, which is built into the app.
// Never commit the private key. Losing it means old keys still work but no
// new ones can be issued for the same app build.

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const keyFile = process.env.NEXART_LICENSE_KEY_FILE || join(homedir(), ".nexart-hq", "license-signing-key.pem");
const pubFile = join(root, "src-tauri", "license-public-key.txt");

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(" ")
    .split(/\s--/)
    .map((s) => s.replace(/^--/, "").trim())
    .filter(Boolean)
    .map((s) => {
      const i = s.indexOf(" ");
      return i < 0 ? [s, "true"] : [s.slice(0, i), s.slice(i + 1).replace(/^"|"$/g, "")];
    }),
);

const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rawPublic = (key) => createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32).toString("base64");

if (!existsSync(keyFile)) {
  mkdirSync(dirname(keyFile), { recursive: true });
  const { privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(keyFile, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  console.log(`Created a new signing key in ${keyFile}. Back it up somewhere safe.`);
}
const priv = createPrivateKey(readFileSync(keyFile));
const pub = rawPublic(priv);
if (!existsSync(pubFile) || readFileSync(pubFile, "utf8").trim() !== pub) {
  writeFileSync(pubFile, `${pub}\n`);
  console.log(`Wrote the public key to ${pubFile}. Commit it and release, so the app knows it.`);
}
if (args.init) process.exit(0);

const plan = args.plan === "lifetime" ? "lifetime" : "year";
if (!args.name || !args.order) {
  console.error('Usage: node scripts/issue-license.mjs --name "Buyer name" --order ORDER-ID [--plan year|lifetime]');
  process.exit(1);
}
const today = new Date().toISOString().slice(0, 10);
const until = plan === "year" ? new Date(Date.now() + 366 * 864e5).toISOString().slice(0, 10) : null;
// Updates stay open for a year even on lifetime; the app keeps working forever.
const payload = { v: 1, plan, name: args.name.slice(0, 80), order: args.order.slice(0, 60), issued: today, until };
const body = Buffer.from(JSON.stringify(payload));
const sig = sign(null, body, priv);
console.log(`NEXART-PRO.${b64url(body)}.${b64url(sig)}`);
