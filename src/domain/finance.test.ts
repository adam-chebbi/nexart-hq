import { describe, expect, it } from "vitest";
import { addDays, daysLate, nextNumber, nextStatuses, paidByMonth, totals, warnings } from "./finance";
import type { Doc, Snapshot } from "./types";

const doc = (over: Partial<Doc>): Doc => ({
  id: "d1",
  kind: "invoice",
  number: "INV-2026-0001",
  client: { name: "Hotel", address: "", email: "", taxId: "" },
  items: [{ description: "Candles", quantity: 3, unitPrice: 12.5 }],
  vatRate: 20,
  currency: "EUR",
  issued: "2026-12-01",
  due: "2026-12-31",
  status: "sent",
  notes: "",
  createdAt: 0,
  statusAt: 0,
  file: null,
  fromQuote: null,
  ...over,
});

describe("invoices", () => {
  it("matches the core's totals and numbers", () => {
    expect(totals([{ description: "x", quantity: 3, unitPrice: 0.333 }], 19)).toEqual({ subtotal: 1, vat: 0.19, total: 1.19 });
    expect(nextNumber([doc({}), doc({ number: "INV-2026-0009" })], "invoice", "2026")).toBe("INV-2026-0010");
    expect(addDays("2026-12-20", 30)).toBe("2027-01-19");
  });

  it("knows what can follow and what is late", () => {
    expect(nextStatuses("invoice", "sent")).toEqual(["paid", "cancelled"]);
    expect(nextStatuses("invoice", "cancelled")).toEqual([]);
    expect(daysLate(doc({}), "2027-01-14")).toBe(14);
    expect(daysLate(doc({ status: "paid" }), "2027-01-14")).toBe(0);
  });

  it("warns only from real data", () => {
    const snap = { state: { docs: [doc({}), doc({ id: "q", kind: "quote", number: "QUO-2026-0001", issued: "2027-01-01" })], leads: [], posts: [] } } as unknown as Snapshot;
    const w = warnings(snap, "2027-01-14");
    expect(w.map((x) => x.kind).sort()).toEqual(["late-invoice", "quote-waiting"]);
  });
});

describe("paid by month", () => {
  it("sums paid invoices by the month they were paid, oldest first, with empty months", () => {
    const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
    const docs = [
      doc({ id: "a", status: "paid", statusAt: at("2026-12-03") }), // 45
      doc({ id: "b", status: "paid", statusAt: at("2026-12-20") }), // 45
      doc({ id: "c", status: "paid", statusAt: at("2026-10-01") }),
      doc({ id: "d", status: "sent", statusAt: at("2026-12-05") }), // not paid
      doc({ id: "e", status: "paid", currency: "USD", statusAt: at("2026-12-05") }), // other currency
      doc({ id: "f", kind: "quote", status: "accepted", statusAt: at("2026-12-05") }),
      doc({ id: "g", status: "paid", statusAt: at("2026-01-05") }), // too old
    ];
    const r = paidByMonth(docs, "EUR", 3, "2026-12-24");
    expect(r).toEqual([
      { month: "2026-10", total: 45 },
      { month: "2026-11", total: 0 },
      { month: "2026-12", total: 90 },
    ]);
  });
  it("crosses the year", () => {
    expect(paidByMonth([], "EUR", 3, "2026-01-10").map((x) => x.month)).toEqual(["2025-11", "2025-12", "2026-01"]);
  });
});
