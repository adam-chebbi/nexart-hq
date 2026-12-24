// The "Do now" list (PRODUCT-REVIEW §2.2): everything that waits for the
// owner, ranked, one main button each. Built only from local data.

import { daysLate, isoToday, totals, warnings } from "./finance";
import type { Snapshot } from "./types";

export type DoAction =
  | { kind: "go"; screen: "approvals" | "money" | "clients" | "social" | "inbox" }
  | { kind: "ask"; departmentId: "finance" | "sales"; text: string };

export interface DoItem {
  id: string;
  /** English text with {placeholders}, translated where shown. */
  text: string;
  vars: Record<string, string | number>;
  button: string;
  action: DoAction;
  /** Higher comes first. */
  rank: number;
  icon: "approvals" | "money" | "clients" | "social" | "alert";
}

export const DO_TEXTS = [
  "{n} drafts are waiting for you.",
  "One draft is waiting for you.",
  "Review",
  "Draft a reminder",
  "Follow up",
  "Open",
] as const;

export function doNow(s: Snapshot, today = isoToday()): DoItem[] {
  const out: DoItem[] = [];
  const drafts = s.state.approvals.filter((a) => a.status === "waiting").length;
  if (drafts) {
    out.push({
      id: "drafts",
      text: drafts === 1 ? "One draft is waiting for you." : "{n} drafts are waiting for you.",
      vars: { n: drafts },
      button: "Review",
      action: { kind: "go", screen: "approvals" },
      rank: 80 + Math.min(drafts, 10),
      icon: "approvals",
    });
  }
  const docs = new Map((s.state.docs ?? []).map((d) => [d.id, d]));
  for (const w of warnings(s, today)) {
    const docId = w.id.replace(/^(late|quote)-/, "");
    const doc = docs.get(docId);
    if (w.kind === "late-invoice" && doc) {
      const tt = totals(doc.items, doc.vatRate);
      out.push({
        id: w.id,
        text: w.text,
        vars: w.vars,
        button: "Draft a reminder",
        action: {
          kind: "ask",
          departmentId: "finance",
          text: `Write a short, polite payment reminder email for invoice ${doc.number} to ${doc.client.name}. Amount: ${tt.total.toFixed(2)} ${doc.currency}. It was due on ${doc.due} (${daysLate(doc, today)} days ago). Do not invent anything else; leave [brackets] for what you do not know.`,
        },
        rank: 100 + Math.min(Number(w.vars.n) || 0, 60),
        icon: "money",
      });
    } else if (w.kind === "quote-waiting") {
      out.push({ id: w.id, text: w.text, vars: w.vars, button: "Follow up", action: { kind: "ask", departmentId: "sales", text: `Write a short, friendly follow-up about quote ${w.vars.number} sent to ${w.vars.client} ${w.vars.n} days ago. Ask if they have questions. Leave [brackets] for anything unknown.` }, rank: 60, icon: "money" });
    } else if (w.kind === "silent-lead") {
      out.push({ id: w.id, text: w.text, vars: w.vars, button: "Follow up", action: { kind: "go", screen: "clients" }, rank: 40, icon: "clients" });
    } else if (w.kind === "missed-post") {
      out.push({ id: w.id, text: w.text, vars: w.vars, button: "Open", action: { kind: "go", screen: "social" }, rank: 50, icon: "social" });
    }
  }
  return out.sort((a, b) => b.rank - a.rank);
}
