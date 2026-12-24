// Invoices and quotes: the same rules as src-tauri/src/finance.rs, for the
// screen. The core stays the authority (numbers, status changes, files).

import type { Doc, DocKind, DocStatus, Line, Snapshot } from "./types";

const round2 = (x: number) => Math.round(x * 100) / 100;

export function totals(items: Line[], vatRate: number) {
  const subtotal = round2(items.reduce((s, l) => s + round2(l.quantity * l.unitPrice), 0));
  const vat = round2((subtotal * vatRate) / 100);
  return { subtotal, vat, total: round2(subtotal + vat) };
}

export function isoToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoToday(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 864e5);
}

/** Days an issued invoice is past due; 0 if it is not late. */
export function daysLate(doc: Doc, today = isoToday()): number {
  if (doc.kind !== "invoice" || doc.status !== "sent" || !doc.due || doc.due >= today) return 0;
  return daysBetween(doc.due, today);
}

export function nextStatuses(kind: DocKind, status: DocStatus): DocStatus[] {
  if (status === "sent") return kind === "invoice" ? ["paid", "cancelled"] : ["accepted", "declined", "cancelled"];
  if (status === "paid") return ["sent"];
  if (status === "accepted" || status === "declined") return ["sent"];
  return [];
}

export function nextNumber(docs: Doc[], kind: DocKind, year: string): string {
  const prefix = `${kind === "invoice" ? "INV" : "QUO"}-${year}-`;
  const last = Math.max(0, ...docs.filter((d) => d.kind === kind && d.number.startsWith(prefix)).map((d) => Number(d.number.slice(prefix.length)) || 0));
  return `${prefix}${String(last + 1).padStart(4, "0")}`;
}

export function money(x: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).format(x);
  } catch {
    return `${x.toFixed(2)} ${currency}`;
  }
}

// ---------- warnings (STRATEGY §4.1, PRD 15) ----------

export interface Warning {
  id: string;
  kind: "late-invoice" | "silent-lead" | "missed-post" | "quote-waiting";
  /** English text with {placeholders}, translated where shown. */
  text: string;
  vars: Record<string, string | number>;
  screen: "money" | "clients" | "social";
}

export const WARNING_TEXTS = [
  "Invoice {number} for {client} is {n} days late.",
  "Quote {number} for {client} has had no answer for {n} days.",
  "{name} has not replied. A short, polite follow-up?",
  "“{title}” was planned for {date} and is not published yet.",
];

/** Real, local signals only. Nothing invented, nothing sent. */
export function warnings(snapshot: Snapshot, today = isoToday()): Warning[] {
  const out: Warning[] = [];
  for (const d of snapshot.state.docs ?? []) {
    const late = daysLate(d, today);
    if (late > 0) out.push({ id: `late-${d.id}`, kind: "late-invoice", text: "Invoice {number} for {client} is {n} days late.", vars: { number: d.number, client: d.client.name, n: late }, screen: "money" });
    if (d.kind === "quote" && d.status === "sent" && daysBetween(d.issued, today) >= 7)
      out.push({ id: `quote-${d.id}`, kind: "quote-waiting", text: "Quote {number} for {client} has had no answer for {n} days.", vars: { number: d.number, client: d.client.name, n: daysBetween(d.issued, today) }, screen: "money" });
  }
  const now = Date.now();
  for (const l of snapshot.state.leads ?? []) {
    const days = Math.floor((now - (l.statusAt || l.fetchedAt)) / 864e5);
    if (l.status === "contacted" && !l.optedOut && days >= 14) out.push({ id: `lead-${l.id}`, kind: "silent-lead", text: "{name} has not replied. A short, polite follow-up?", vars: { name: l.name }, screen: "clients" });
  }
  for (const p of snapshot.state.posts ?? []) {
    const missing = p.networks.filter((n) => !p.published[n]);
    if (p.status === "approved" && p.date < today && missing.length) out.push({ id: `post-${p.id}`, kind: "missed-post", text: "“{title}” was planned for {date} and is not published yet.", vars: { title: p.title, date: p.date }, screen: "social" });
  }
  return out;
}

/**
 * Money received per month, for the last `months` months (oldest first).
 * Only paid invoices in one currency count; the month is when it was marked paid.
 */
export function paidByMonth(docs: Doc[], currency: string, months = 6, today = isoToday()): { month: string; total: number }[] {
  const [y, m] = today.split("-").map(Number);
  const keys = Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
  const sums = new Map(keys.map((k) => [k, 0]));
  for (const d of docs) {
    if (d.kind !== "invoice" || d.status !== "paid" || d.currency !== currency) continue;
    const k = new Date(d.statusAt).toISOString().slice(0, 7);
    if (sums.has(k)) sums.set(k, sums.get(k)! + totals(d.items, d.vatRate).total);
  }
  return keys.map((k) => ({ month: k, total: Math.round(sums.get(k)! * 100) / 100 }));
}
