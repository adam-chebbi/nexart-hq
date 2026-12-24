import { useMemo, useState } from "react";
import { backend } from "../backend";
import { addDays, daysLate, isoToday, money, nextStatuses, paidByMonth, totals } from "../domain/finance";
import type { Billing, Doc, DocInput, DocKind, DocStatus, Line } from "../domain/types";
import { locale, t, tn } from "../i18n";
import { useStore } from "../store";
import { Alert, confirmAction, Pill, Stat, Tabs, type Tone } from "../design/kit";
import { BarChart } from "../design/chart";

// Invoices and quotes (STRATEGY §4.1). Made on this computer. The app never
// sends them and never takes a payment: it prepares, the owner decides.

const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

export const STATUS_LABEL: Record<DocStatus, string> = {
  draft: "Draft",
  sent: "Issued",
  paid: "Paid",
  accepted: "Accepted",
  declined: "Declined",
  cancelled: "Cancelled",
};

export const ACTION_LABEL: Record<DocStatus, string> = {
  draft: "Back to draft",
  sent: "Back to issued",
  paid: "Mark as paid",
  accepted: "Mark as accepted",
  declined: "Mark as declined",
  cancelled: "Cancel it",
};

type Tab = "invoice" | "quote" | "details";

export function MoneyScreen() {
  const { snapshot, apply } = useStore();
  const [tab, setTab] = useState<Tab>("invoice");
  const [editing, setEditing] = useState<DocInput | null>(null);
  if (!snapshot) return null;
  const docs = snapshot.state.docs ?? [];
  const billing = snapshot.state.billing ?? null;
  const currency = snapshot.state.profile.currency || "EUR";

  const blank = (kind: DocKind): DocInput => {
    const today = isoToday();
    return {
      kind,
      client: { name: "", address: "", email: "", taxId: "" },
      items: [{ description: "", quantity: 1, unitPrice: 0 }],
      vatRate: billing?.vatRate ?? 0,
      currency,
      issued: today,
      due: addDays(today, kind === "invoice" ? (billing?.dueDays ?? 30) : 30),
      notes: "",
    };
  };

  return (
    <div className="page page-wide money">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Money")}</h1>
          <p className="muted">{t("Invoices and quotes, made on this computer. The app never sends them and never takes a payment: you do.")}</p>
        </div>
        <Tabs<Tab>
          label={t("Money")}
          value={tab}
          onChange={setTab}
          items={[
            { id: "invoice", label: t("Invoices") },
            { id: "quote", label: t("Quotes") },
            { id: "details", label: t("Company details") },
          ]}
        />
      </header>

      {tab === "details" ? (
        <BillingForm billing={billing} onSaved={() => setTab("invoice")} />
      ) : (
        <>
          {!billing && (
            <Alert
              tone="accent"
              action={
                <button className="btn btn-small" onClick={() => setTab("details")}>
                  {t("Add them")}
                </button>
              }
            >
              {t("Add your company details once. They are printed on every invoice and quote.")}
            </Alert>
          )}
          {tab === "invoice" && <Summary docs={docs} currency={currency} />}
          {editing && editing.kind === tab ? (
            <Editor
              key={editing.id ?? "new"}
              doc={editing}
              onClose={() => setEditing(null)}
              onSave={async (d) => {
                if (await apply(() => backend.docSave(d))) setEditing(null);
              }}
            />
          ) : (
            <div className="money-bar">
              <button className="btn btn-primary btn-small" onClick={() => setEditing(blank(tab))}>
                {tab === "invoice" ? t("New invoice") : t("New quote")}
              </button>
            </div>
          )}
          <DocList docs={docs.filter((d) => d.kind === tab)} onEdit={(d) => setEditing({ ...d })} />
        </>
      )}
    </div>
  );
}

/** A late invoice needs the owner, so it takes sunrise; the rest are plain states. */
const STATUS_TONE: Record<Doc["status"], Tone> = { draft: "neutral", sent: "info", paid: "success", accepted: "success", declined: "error", cancelled: "neutral" };

function Summary({ docs, currency }: { docs: Doc[]; currency: string }) {
  const lc = locale();
  const month = isoToday().slice(0, 7);
  const sum = (list: Doc[]) => list.filter((d) => d.currency === currency).reduce((s, d) => s + totals(d.items, d.vatRate).total, 0);
  const invoices = docs.filter((d) => d.kind === "invoice");
  const unpaid = invoices.filter((d) => d.status === "sent");
  const late = unpaid.filter((d) => daysLate(d) > 0);
  const paid = invoices.filter((d) => d.status === "paid" && new Date(d.statusAt).toISOString().slice(0, 7) === month);
  const byMonth = paidByMonth(docs, currency, 6);
  const monthName = (k: string, style: "short" | "long") => new Date(`${k}-15T12:00:00Z`).toLocaleDateString(lc, style === "short" ? { month: "short" } : { month: "long", year: "numeric" });
  const fmt = (v: number) => money(v, currency, lc);
  return (
    <section className="money-summary card" aria-label={t("Summary")}>
      <div className="stats">
        <Stat label={t("Waiting to be paid")} value={fmt(sum(unpaid))} note={tn(unpaid.length, "{n} invoice", "{n} invoices")} />
        <Stat label={t("Late")} value={fmt(sum(late))} note={late.length ? tn(late.length, "{n} invoice", "{n} invoices") : t("None")} needs={late.length > 0} />
        <Stat label={t("Paid this month")} value={fmt(sum(paid))} note={tn(paid.length, "{n} invoice", "{n} invoices")} />
      </div>
      {invoices.some((d) => d.status === "paid") && (
        <BarChart title={t("Paid by month")} format={fmt} data={byMonth.map((m) => ({ label: monthName(m.month, "short"), full: monthName(m.month, "long"), value: m.total }))} />
      )}
    </section>
  );
}

function DocList({ docs, onEdit }: { docs: Doc[]; onEdit(d: Doc): void }) {
  const { apply, openAsk } = useStore();
  const [note, setNote] = useState<string | null>(null);
  const lc = locale();
  if (!docs.length) return <p className="muted">{t("Nothing here yet. Make the first one above; it stays a draft until you issue it.")}</p>;
  const sorted = [...docs].sort((a, b) => b.createdAt - a.createdAt);

  const issue = async (d: Doc) => {
    const what = d.kind === "invoice" ? t("this invoice") : t("this quote");
    const tt = totals(d.items, d.vatRate);
    const ok = await confirmAction({
      title: d.kind === "invoice" ? t("Issue this invoice?") : t("Issue this quote?"),
      body: t("Issue {what}? It gets the next number, is dated today and can no longer change. The app does not send it.", { what }),
      details: [t("Client: {name}", { name: d.client.name || "—" }), t("Total: {amount}", { amount: money(tt.total, d.currency, locale()) })],
      confirm: t("Issue"),
    });
    if (!ok) return;
    await apply(() => backend.docIssue(d.id));
  };
  const remind = (d: Doc) => {
    const tt = totals(d.items, d.vatRate);
    openAsk({
      departmentId: "finance",
      text: `Write a short, polite payment reminder email for invoice ${d.number} to ${d.client.name}. Amount: ${tt.total.toFixed(2)} ${d.currency}. It was due on ${d.due} (${daysLate(d)} days ago). Do not invent anything else; leave [brackets] for what you do not know.`,
    });
  };
  const sendEmail = (d: Doc) => {
    const tt = totals(d.items, d.vatRate);
    openAsk({
      departmentId: "finance",
      text: `Write a short email to send ${d.kind === "invoice" ? "invoice" : "quote"} ${d.number} to ${d.client.name}. Amount: ${tt.total.toFixed(2)} ${d.currency}${d.due ? `, ${d.kind === "invoice" ? "due" : "valid until"} ${d.due}` : ""}. The document is attached as a file. Keep it warm and brief.`,
    });
  };

  return (
    <>
      <table className="usage-table money-table">
        <thead>
          <tr>
            <th>{t("Number")}</th>
            <th>{t("Client")}</th>
            <th>{t("Date")}</th>
            <th className="n">{t("Total")}</th>
            <th>{t("Status")}</th>
            <th>{t("Actions")}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((d) => {
            const late = daysLate(d);
            return (
              <tr key={d.id}>
                <td>{d.number || <span className="muted">{t("Draft")}</span>}</td>
                <td>{d.client.name}</td>
                <td className="small">
                  {d.issued}
                  {d.due && <span className="muted"> → {d.due}</span>}
                </td>
                <td className="n">{money(totals(d.items, d.vatRate).total, d.currency, lc)}</td>
                <td>
                  <Pill tone={late ? "accent" : STATUS_TONE[d.status]}>{late ? t("{n} days late", { n: late }) : t(STATUS_LABEL[d.status])}</Pill>
                </td>
                <td className="doc-actions">
                  {d.status === "draft" ? (
                    <>
                      <button className="btn btn-small" onClick={() => onEdit(d)}>
                        {t("Edit")}
                      </button>
                      <button className="btn btn-primary btn-small" onClick={() => void issue(d)}>
                        {t("Issue")}
                      </button>
                      <button className="btn btn-ghost btn-small" onClick={async () => (await confirmAction({ title: t("Delete this draft?"), confirm: t("Delete"), tone: "danger" })) && void apply(() => backend.docDelete(d.id))}>
                        {t("Delete")}
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="btn btn-small" onClick={() => backend.docOpen(d.id).catch((e: unknown) => setNote(message(e)))}>
                        {t("Print or save as PDF")}
                      </button>
                      {d.status === "sent" && (
                        <button className="btn btn-small" onClick={() => sendEmail(d)}>
                          {t("Draft the email")}
                        </button>
                      )}
                      {late > 0 && (
                        <button className="btn btn-small" onClick={() => remind(d)}>
                          {t("Draft a reminder")}
                        </button>
                      )}
                      {d.kind === "quote" && d.status === "accepted" && (
                        <button className="btn btn-primary btn-small" onClick={() => void apply(() => backend.docFromQuote(d.id))}>
                          {t("Make the invoice")}
                        </button>
                      )}
                      {nextStatuses(d.kind, d.status).map((s) => (
                        <button
                          key={s}
                          className={`btn btn-small ${s === "cancelled" ? "btn-ghost" : ""}`}
                          onClick={async () =>
                            (s !== "cancelled" || (await confirmAction({ title: t("Cancel {number}?", { number: d.number }), body: t("Cancel {number}? It stays in the list, marked cancelled.", { number: d.number }), confirm: t("Cancel it"), cancel: t("Keep it"), tone: "danger" }))) &&
                            void apply(() => backend.docSetStatus(d.id, s))
                          }
                        >
                          {t(ACTION_LABEL[s])}
                        </button>
                      ))}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {note && <p className="small error">{note}</p>}
    </>
  );
}

function Editor({ doc, onSave, onClose }: { doc: DocInput; onSave(d: DocInput): Promise<void>; onClose(): void }) {
  const [d, setD] = useState<DocInput>(doc);
  const lc = locale();
  const set = (patch: Partial<DocInput>) => setD((x) => ({ ...x, ...patch }));
  const setLine = (i: number, patch: Partial<Line>) => set({ items: d.items.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  const tt = useMemo(() => totals(d.items, d.vatRate), [d.items, d.vatRate]);
  const ready = d.client.name.trim() && d.items.length && d.items.every((l) => l.description.trim() && l.quantity > 0 && l.unitPrice >= 0);

  return (
    <section className="card money-editor" aria-label={d.kind === "invoice" ? t("Invoice") : t("Quote")}>
      <header className="first-steps-head">
        <h2 className="title">{d.id ? t("Edit the draft") : d.kind === "invoice" ? t("New invoice") : t("New quote")}</h2>
        <button className="btn btn-ghost btn-small" onClick={onClose}>
          {t("Close")}
        </button>
      </header>
      <div className="form-grid">
        <label className="field">
          <span className="small">{t("Client")}</span>
          <input value={d.client.name} onChange={(e) => set({ client: { ...d.client, name: e.target.value } })} placeholder={t("Business or person")} />
        </label>
        <label className="field">
          <span className="small">{t("Client email")}</span>
          <input type="email" value={d.client.email} onChange={(e) => set({ client: { ...d.client, email: e.target.value } })} />
        </label>
        <label className="field span2">
          <span className="small">{t("Client address")}</span>
          <textarea rows={2} value={d.client.address} onChange={(e) => set({ client: { ...d.client, address: e.target.value } })} />
        </label>
        <label className="field">
          <span className="small">{t("Client tax ID (optional)")}</span>
          <input value={d.client.taxId} onChange={(e) => set({ client: { ...d.client, taxId: e.target.value } })} />
        </label>
        <label className="field">
          <span className="small">{d.kind === "invoice" ? t("Due on") : t("Valid until")}</span>
          <input type="date" value={d.due} onChange={(e) => set({ due: e.target.value })} />
        </label>
      </div>

      <table className="usage-table money-lines">
        <thead>
          <tr>
            <th>{t("Description")}</th>
            <th className="n">{t("Qty")}</th>
            <th className="n">{t("Unit price")}</th>
            <th className="n">{t("Amount")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {d.items.map((l, i) => (
            <tr key={i}>
              <td>
                <input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} aria-label={t("Description")} />
              </td>
              <td className="n">
                <input type="number" min={0} step="any" value={l.quantity} onChange={(e) => setLine(i, { quantity: Number(e.target.value) })} aria-label={t("Qty")} />
              </td>
              <td className="n">
                <input type="number" min={0} step="0.01" value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: Number(e.target.value) })} aria-label={t("Unit price")} />
              </td>
              <td className="n">{money(l.quantity * l.unitPrice, d.currency, lc)}</td>
              <td>
                {d.items.length > 1 && (
                  <button className="btn btn-ghost btn-small" onClick={() => set({ items: d.items.filter((_, j) => j !== i) })} aria-label={t("Remove")}>
                    ✕
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn btn-small" onClick={() => set({ items: [...d.items, { description: "", quantity: 1, unitPrice: 0 }] })}>
        {t("+ Line")}
      </button>

      <div className="money-foot">
        <div className="form-grid">
          <label className="field">
            <span className="small">{t("VAT rate (%)")}</span>
            <input type="number" min={0} max={100} step="0.1" value={d.vatRate} onChange={(e) => set({ vatRate: Number(e.target.value) })} />
          </label>
          <label className="field">
            <span className="small">{t("Currency")}</span>
            <input value={d.currency} maxLength={3} onChange={(e) => set({ currency: e.target.value.toUpperCase() })} />
          </label>
          <label className="field span2">
            <span className="small">{t("Notes printed on the document (optional)")}</span>
            <textarea rows={2} value={d.notes} onChange={(e) => set({ notes: e.target.value })} />
          </label>
        </div>
        <table className="money-totals">
          <tbody>
            <tr>
              <td>{t("Subtotal")}</td>
              <td className="n">{money(tt.subtotal, d.currency, lc)}</td>
            </tr>
            <tr>
              <td>{t("VAT")}</td>
              <td className="n">{money(tt.vat, d.currency, lc)}</td>
            </tr>
            <tr className="grand">
              <td>{t("Total")}</td>
              <td className="n">{money(tt.total, d.currency, lc)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="muted small">{t("Saved as a draft without a number. Issue it from the list when it is right.")}</p>
      <div className="form-actions">
        <button className="btn btn-primary" disabled={!ready} onClick={() => void onSave(d)}>
          {t("Save draft")}
        </button>
      </div>
    </section>
  );
}

function BillingForm({ billing, onSaved }: { billing: Billing | null; onSaved(): void }) {
  const { apply, snapshot } = useStore();
  const [b, setB] = useState<Billing>(
    billing ?? { legalName: snapshot?.state.profile.name ?? "", address: "", email: "", taxId: "", paymentDetails: "", vatRate: 0, dueDays: 30, footer: "" },
  );
  const set = (patch: Partial<Billing>) => setB((x) => ({ ...x, ...patch }));
  return (
    <section className="card money-editor">
      <p className="muted small">{t("Printed on every invoice and quote. Check the legal mentions your country requires (for example a registration number); the app does not invent them.")}</p>
      <div className="form-grid">
        <label className="field">
          <span className="small">{t("Legal name")}</span>
          <input value={b.legalName} onChange={(e) => set({ legalName: e.target.value })} />
        </label>
        <label className="field">
          <span className="small">{t("Email")}</span>
          <input type="email" value={b.email} onChange={(e) => set({ email: e.target.value })} />
        </label>
        <label className="field span2">
          <span className="small">{t("Address")}</span>
          <textarea rows={2} value={b.address} onChange={(e) => set({ address: e.target.value })} />
        </label>
        <label className="field">
          <span className="small">{t("Tax or registration ID")}</span>
          <input value={b.taxId} onChange={(e) => set({ taxId: e.target.value })} />
        </label>
        <label className="field">
          <span className="small">{t("Default VAT rate (%)")}</span>
          <input type="number" min={0} max={100} step="0.1" value={b.vatRate} onChange={(e) => set({ vatRate: Number(e.target.value) })} />
        </label>
        <label className="field">
          <span className="small">{t("Days to pay")}</span>
          <input type="number" min={0} max={365} value={b.dueDays} onChange={(e) => set({ dueDays: Math.max(0, Math.round(Number(e.target.value))) })} />
        </label>
        <label className="field span2">
          <span className="small">{t("How to pay you (bank details or a payment link you already have)")}</span>
          <textarea rows={3} value={b.paymentDetails} onChange={(e) => set({ paymentDetails: e.target.value })} />
        </label>
        <label className="field span2">
          <span className="small">{t("Footer (legal mentions)")}</span>
          <textarea rows={2} value={b.footer} onChange={(e) => set({ footer: e.target.value })} />
        </label>
      </div>
      <div className="form-actions">
        <button className="btn btn-primary" disabled={!b.legalName.trim()} onClick={async () => (await apply(() => backend.billingSave(b))) && onSaved()}>
          {t("Save")}
        </button>
      </div>
    </section>
  );
}
