import { describe, expect, it } from "vitest";
import { addDays, daysLate, nextNumber, nextStatuses, totals, warnings } from "./finance";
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
