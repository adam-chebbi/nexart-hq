// One-off helper: wraps visible English text in t("…") in .tsx files.
//   node scripts/i18n-wrap.mjs src/screens/Approvals.tsx …
// It wraps JSX text, and the placeholder, title and aria-label attributes,
// and plain strings in JSX conditionals ({open ? "Hide" : "Show"}). It
// prints every sentence that is split by an expression, to be fixed by hand.

import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const ATTRS = new Set(["placeholder", "title", "aria-label", "alt"]);
const SKIP_TAGS = new Set(["kbd", "code", "pre"]);
const words = (s) => /[A-Za-z]{2,}/.test(s);

for (const file of process.argv.slice(2)) {
  const src = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = [];
  const split = [];

  const tagOf = (n) => {
    let p = n.parent;
    while (p && !ts.isJsxElement(p)) p = p.parent;
    return p ? p.openingElement.tagName.getText(sf) : "";
  };
  const inJsx = (n) => {
    for (let p = n.parent; p; p = p.parent) {
      if (ts.isJsxExpression(p)) return true;
      if (ts.isArrowFunction(p) || ts.isFunctionDeclaration(p) || ts.isCallExpression(p)) return false;
    }
    return false;
  };

  const visit = (n) => {
    if (ts.isJsxText(n)) {
      const raw = n.getText(sf);
      const text = raw.replace(/\s+/g, " ").trim();
      if (text && words(text) && !SKIP_TAGS.has(tagOf(n))) {
        const lead = raw.match(/^\s*/)[0];
        const trail = raw.match(/\s*$/)[0];
        const keepLead = /\n/.test(lead) ? lead : lead ? '{" "}' : "";
        const keepTrail = /\n/.test(trail) ? trail : trail ? '{" "}' : "";
        edits.push([n.getStart(sf), n.getEnd(), `${keepLead}{t(${JSON.stringify(text)})}${keepTrail}`]);
        const siblings = n.parent.children ?? [];
        if (siblings.some((c) => ts.isJsxExpression(c) && c.expression && !ts.isStringLiteral(c.expression))) split.push(text);
      }
    } else if (ts.isJsxAttribute(n) && n.initializer && ts.isStringLiteral(n.initializer) && ATTRS.has(n.name.getText(sf))) {
      const v = n.initializer.text;
      if (words(v)) edits.push([n.initializer.getStart(sf), n.initializer.getEnd(), `{t(${JSON.stringify(v)})}`]);
    } else if (ts.isStringLiteral(n) && inJsx(n) && words(n.text) && /[A-Z]/.test(n.text[0]) && n.text.includes(" ") !== undefined) {
      const p = n.parent;
      const ok = ts.isConditionalExpression(p) || (ts.isBinaryExpression(p) && ["??", "||", "&&"].includes(p.operatorToken.getText(sf)));
      if (ok && !ts.isJsxAttribute(p.parent) && !/^[a-z-]+$/.test(n.text)) edits.push([n.getStart(sf), n.getEnd(), `t(${JSON.stringify(n.text)})`]);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (!edits.length) continue;

  let out = src;
  for (const [a, b, r] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + r + out.slice(b);
  if (!/from "\.\.\/i18n"/.test(out)) {
    const lastImport = [...out.matchAll(/^import .*;$/gm)].pop();
    const at = lastImport.index + lastImport[0].length;
    out = `${out.slice(0, at)}\nimport { t } from "../i18n";${out.slice(at)}`;
  }
  writeFileSync(file, out);
  console.log(`${file}: ${edits.length} strings`);
  for (const s of split) console.log(`  split: ${s}`);
}
