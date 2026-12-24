import { describe, expect, it } from "vitest";
import { doNow } from "./doNow";
import type { Snapshot } from "./types";

const snap = (state: Partial<Snapshot["state"]>): Snapshot =>
  ({ root: "", brief: "", events: [], state: { profile: {} as never, departments: [], approvals: [], ...state } }) as Snapshot;

describe("Do now", () => {
  it("is empty when nothing waits", () => {
    expect(doNow(snap({}))).toEqual([]);
  });

  it("puts late money first, then drafts", () => {
    const list = doNow(
      snap({
        approvals: [{ id: "a", status: "waiting" } as never, { id: "b", status: "waiting" } as never],
        docs: [
          {
            id: "d1",
            kind: "invoice",
            number: "INV-2026-0001",
            client: { name: "Hôtel des Arts", address: "", email: "", taxId: "" },
            items: [{ description: "Candles", quantity: 2, unitPrice: 50 }],
            vatRate: 20,
            currency: "EUR",
            issued: "2026-11-01",
            due: "2026-12-01",
            status: "sent",
            notes: "",
            createdAt: 0,
            statusAt: 0,
            file: null,
          } as never,
        ],
      }),
      "2026-12-10",
    );
    expect(list.map((x) => x.id)).toEqual(["late-d1", "drafts"]);
    expect(list[0].action).toMatchObject({ kind: "ask", departmentId: "finance" });
    expect(list[0].action.kind === "ask" && list[0].action.text).toContain("120.00 EUR");
    expect(list[1].vars.n).toBe(2);
  });
});
