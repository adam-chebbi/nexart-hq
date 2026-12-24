//! Invoices and quotes (STRATEGY §4.1). Made and kept on this computer.
//!
//! Rules kept here, not in the interface:
//! - A draft has no number. The number is given when the owner issues it,
//!   in order, per kind and per year, so no number is skipped or reused.
//! - An issued document never changes. To correct one, cancel it and make a
//!   new one, as accounting rules expect.
//! - Issuing writes a printable file to finance/; the app never sends it.
//!   The owner sends it and marks it sent, and the payment step stays theirs.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Invoice,
    Quote,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Draft,
    /// Issued (numbered) and handed to the client.
    Sent,
    Paid,
    Accepted,
    Declined,
    Cancelled,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Party {
    pub name: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub tax_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub description: String,
    pub quantity: f64,
    pub unit_price: f64,
}

/// The company's own details, printed on every document.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Billing {
    pub legal_name: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub tax_id: String,
    /// Bank account or a payment link the owner already has. Printed as text.
    #[serde(default)]
    pub payment_details: String,
    /// Default VAT rate in percent.
    #[serde(default)]
    pub vat_rate: f64,
    /// Default days until an invoice is due.
    #[serde(default = "thirty")]
    pub due_days: u32,
    #[serde(default)]
    pub footer: String,
}

fn thirty() -> u32 {
    30
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Doc {
    pub id: String,
    pub kind: Kind,
    /// Empty while it is a draft.
    #[serde(default)]
    pub number: String,
    pub client: Party,
    pub items: Vec<Line>,
    pub vat_rate: f64,
    pub currency: String,
    /// YYYY-MM-DD. For a draft, the planned date; set to the issue day on issue.
    pub issued: String,
    /// Invoice: payment due. Quote: valid until.
    #[serde(default)]
    pub due: String,
    pub status: Status,
    #[serde(default)]
    pub notes: String,
    pub created_at: u64,
    #[serde(default)]
    pub status_at: u64,
    /// The printable file, relative to the company folder.
    #[serde(default)]
    pub file: Option<String>,
    /// The quote an invoice came from.
    #[serde(default)]
    pub from_quote: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocInput {
    pub id: Option<String>,
    pub kind: Kind,
    pub client: Party,
    pub items: Vec<Line>,
    pub vat_rate: f64,
    pub currency: String,
    pub issued: String,
    #[serde(default)]
    pub due: String,
    #[serde(default)]
    pub notes: String,
}

pub struct Totals {
    pub subtotal: f64,
    pub vat: f64,
    pub total: f64,
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

pub fn totals(doc_items: &[Line], vat_rate: f64) -> Totals {
    let subtotal = round2(doc_items.iter().map(|l| round2(l.quantity * l.unit_price)).sum());
    let vat = round2(subtotal * vat_rate / 100.0);
    Totals { subtotal, vat, total: round2(subtotal + vat) }
}

fn valid_day(d: &str) -> bool {
    let b = d.as_bytes();
    d.len() == 10 && b[4] == b'-' && b[7] == b'-' && d.chars().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
}

pub fn check(input: &DocInput) -> Result<(), String> {
    if input.client.name.trim().is_empty() {
        return Err("Add the client's name.".into());
    }
    if input.items.is_empty() {
        return Err("Add at least one line.".into());
    }
    for l in &input.items {
        if l.description.trim().is_empty() {
            return Err("Every line needs a description.".into());
        }
        if !l.quantity.is_finite() || !l.unit_price.is_finite() || l.quantity <= 0.0 || l.unit_price < 0.0 {
            return Err("Quantities must be above 0 and prices 0 or more.".into());
        }
    }
    if !input.vat_rate.is_finite() || !(0.0..=100.0).contains(&input.vat_rate) {
        return Err("The VAT rate must be between 0 and 100.".into());
    }
    if !valid_day(&input.issued) || (!input.due.is_empty() && !valid_day(&input.due)) {
        return Err("Dates must look like 2026-12-31.".into());
    }
    if input.currency.trim().len() != 3 {
        return Err("The currency must be a 3-letter code such as EUR.".into());
    }
    Ok(())
}

/// The next number for this kind and year, after every issued one.
pub fn next_number(docs: &[Doc], kind: Kind, year: &str) -> String {
    let prefix = format!("{}-{year}-", if kind == Kind::Invoice { "INV" } else { "QUO" });
    let last = docs
        .iter()
        .filter(|d| d.kind == kind)
        .filter_map(|d| d.number.strip_prefix(&prefix)?.parse::<u32>().ok())
        .max()
        .unwrap_or(0);
    format!("{prefix}{:04}", last + 1)
}

/// What may follow the current status.
pub fn can_move(kind: Kind, from: Status, to: Status) -> bool {
    use Status::*;
    match (kind, from, to) {
        (_, Sent, Cancelled) => true,
        (Kind::Invoice, Sent, Paid) => true,
        (Kind::Invoice, Paid, Sent) => true, // marked paid by mistake
        (Kind::Quote, Sent, Accepted | Declined) => true,
        (Kind::Quote, Accepted | Declined, Sent) => true,
        _ => false,
    }
}

/// Days since 1970-01-01 for a YYYY-MM-DD date (civil calendar).
pub fn day_number(d: &str) -> i64 {
    let y: i64 = d.get(0..4).and_then(|s| s.parse().ok()).unwrap_or(1970);
    let m: i64 = d.get(5..7).and_then(|s| s.parse().ok()).unwrap_or(1);
    let day: i64 = d.get(8..10).and_then(|s| s.parse().ok()).unwrap_or(1);
    let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

pub fn today() -> String {
    let days = (crate::workspace::now_ms() / 86_400_000) as i64;
    from_day_number(days)
}

pub fn from_day_number(z: i64) -> String {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}")
}

pub fn add_days(day: &str, n: u32) -> String {
    from_day_number(day_number(day) + n as i64)
}

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

fn money(x: f64, currency: &str, fr: bool) -> String {
    let whole = x.abs().trunc() as u64;
    let cents = ((x.abs() - x.abs().trunc()) * 100.0).round() as u64;
    let (whole, cents) = if cents == 100 { (whole + 1, 0) } else { (whole, cents) };
    let digits = whole.to_string();
    let mut grouped = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            grouped.push(if fr { '\u{202f}' } else { ',' });
        }
        grouped.push(c);
    }
    let sign = if x < 0.0 { "-" } else { "" };
    if fr { format!("{sign}{grouped},{cents:02}\u{a0}{currency}") } else { format!("{sign}{currency} {grouped}.{cents:02}") }
}

fn num(x: f64, fr: bool) -> String {
    let s = if x.fract() == 0.0 { format!("{x:.0}") } else { format!("{x}") };
    if fr { s.replace('.', ",") } else { s }
}

/// A self-contained printable page. Open it in any browser and print or
/// "Save as PDF". No script, no outside file.
pub fn render_html(doc: &Doc, billing: &Billing, fr: bool) -> String {
    let l = |en: &'static str, f: &'static str| if fr { f } else { en };
    let title = match doc.kind {
        Kind::Invoice => l("Invoice", "Facture"),
        Kind::Quote => l("Quote", "Devis"),
    };
    let t = totals(&doc.items, doc.vat_rate);
    let rows: String = doc
        .items
        .iter()
        .map(|it| {
            format!(
                "<tr><td>{}</td><td class=n>{}</td><td class=n>{}</td><td class=n>{}</td></tr>",
                esc(&it.description),
                num(it.quantity, fr),
                money(it.unit_price, &doc.currency, fr),
                money(round2(it.quantity * it.unit_price), &doc.currency, fr)
            )
        })
        .collect();
    let party = |p: &Party| {
        let mut s = format!("<strong>{}</strong>", esc(&p.name));
        for line in p.address.lines().filter(|x| !x.trim().is_empty()) {
            s.push_str(&format!("<br>{}", esc(line)));
        }
        if !p.email.is_empty() {
            s.push_str(&format!("<br>{}", esc(&p.email)));
        }
        if !p.tax_id.is_empty() {
            s.push_str(&format!("<br>{} {}", l("Tax ID:", "N° fiscal :"), esc(&p.tax_id)));
        }
        s
    };
    let me = Party { name: billing.legal_name.clone(), address: billing.address.clone(), email: billing.email.clone(), tax_id: billing.tax_id.clone() };
    let due_label = match doc.kind {
        Kind::Invoice => l("Due", "Échéance"),
        Kind::Quote => l("Valid until", "Valable jusqu’au"),
    };
    let number = if doc.number.is_empty() { l("DRAFT", "BROUILLON").to_string() } else { doc.number.clone() };
    let pay = if doc.kind == Kind::Invoice && !billing.payment_details.trim().is_empty() {
        format!("<h3>{}</h3><p class=pre>{}</p>", l("How to pay", "Règlement"), esc(&billing.payment_details))
    } else {
        String::new()
    };
    let notes = if doc.notes.trim().is_empty() { String::new() } else { format!("<p class=pre>{}</p>", esc(&doc.notes)) };
    let footer = if billing.footer.trim().is_empty() { String::new() } else { format!("<footer class=pre>{}</footer>", esc(&billing.footer)) };
    let sep = if fr { "\u{a0}: " } else { ": " };
    let due = if doc.due.is_empty() { String::new() } else { format!("<br>{due_label}{sep}{}", esc(&doc.due)) };
    format!(
        r#"<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><title>{title} {num}</title>
<style>
body{{font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#0f1724;max-width:760px;margin:40px auto;padding:0 24px}}
header{{display:flex;justify-content:space-between;gap:24px;margin-bottom:32px}}
h1{{font-size:28px;margin:0 0 4px}} h3{{margin:24px 0 4px;font-size:14px}}
table{{width:100%;border-collapse:collapse;margin-top:24px}} th,td{{padding:8px 6px;border-bottom:1px solid #dde3ea;text-align:left;vertical-align:top}}
th{{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#556}} .n{{text-align:right;white-space:nowrap}}
.totals{{margin-left:auto;width:280px;margin-top:12px}} .totals td{{border:0;padding:4px 6px}} .grand td{{font-weight:700;font-size:16px;border-top:2px solid #0f1724}}
.pre{{white-space:pre-wrap}} footer{{margin-top:40px;color:#556;font-size:12px}}
@media print{{body{{margin:0}}}}
</style></head><body>
<header><div>{me}</div><div style="text-align:right"><h1>{title}</h1><strong>{num}</strong><br>{date_label}{sep}{issued}{due}</div></header>
<div><span style="color:#556">{to}</span><br>{client}</div>
<table><thead><tr><th>{desc}</th><th class=n>{qty}</th><th class=n>{unit}</th><th class=n>{amount}</th></tr></thead><tbody>{rows}</tbody></table>
<table class=totals><tr><td>{sub}</td><td class=n>{subtotal}</td></tr><tr><td>{vat_label} {rate}%</td><td class=n>{vat}</td></tr><tr class=grand><td>{total_label}</td><td class=n>{total}</td></tr></table>
{pay}{notes}{footer}
</body></html>"#,
        lang = if fr { "fr" } else { "en" },
        num = esc(&number),
        me = party(&me),
        date_label = l("Date", "Date"),
        issued = esc(&doc.issued),
        to = match doc.kind {
            Kind::Invoice => l("Billed to", "Facturé à"),
            Kind::Quote => l("For", "Pour"),
        },
        client = party(&doc.client),
        desc = l("Description", "Désignation"),
        qty = l("Qty", "Qté"),
        unit = l("Unit price", "Prix unitaire"),
        amount = l("Amount", "Montant"),
        sub = l("Subtotal", "Total HT"),
        subtotal = money(t.subtotal, &doc.currency, fr),
        vat_label = l("VAT", "TVA"),
        rate = num(doc.vat_rate, fr),
        vat = money(t.vat, &doc.currency, fr),
        total_label = l("Total", "Total TTC"),
        total = money(t.total, &doc.currency, fr),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(kind: Kind, number: &str) -> Doc {
        Doc {
            id: number.into(),
            kind,
            number: number.into(),
            client: Party { name: "Hôtel <Lyon>".into(), ..Default::default() },
            items: vec![Line { description: "Candles".into(), quantity: 3.0, unit_price: 12.5 }],
            vat_rate: 20.0,
            currency: "EUR".into(),
            issued: "2026-12-01".into(),
            due: "2026-12-31".into(),
            status: Status::Sent,
            notes: String::new(),
            created_at: 0,
            status_at: 0,
            file: None,
            from_quote: None,
        }
    }

    #[test]
    fn numbers_follow_each_other_per_kind_and_year() {
        let docs = vec![doc(Kind::Invoice, "INV-2026-0001"), doc(Kind::Invoice, "INV-2026-0007"), doc(Kind::Quote, "QUO-2026-0002"), doc(Kind::Invoice, "INV-2025-0040")];
        assert_eq!(next_number(&docs, Kind::Invoice, "2026"), "INV-2026-0008");
        assert_eq!(next_number(&docs, Kind::Quote, "2026"), "QUO-2026-0003");
        assert_eq!(next_number(&docs, Kind::Invoice, "2027"), "INV-2027-0001");
    }

    #[test]
    fn totals_round_to_cents() {
        let t = totals(&[Line { description: "x".into(), quantity: 3.0, unit_price: 0.333 }], 19.0);
        assert_eq!((t.subtotal, t.vat, t.total), (1.0, 0.19, 1.19));
    }

    #[test]
    fn dates() {
        assert_eq!(add_days("2026-12-20", 30), "2027-01-19");
        assert_eq!(from_day_number(day_number("2028-02-29")), "2028-02-29");
    }

    #[test]
    fn issued_documents_follow_the_rules() {
        assert!(can_move(Kind::Invoice, Status::Sent, Status::Paid));
        assert!(!can_move(Kind::Invoice, Status::Paid, Status::Draft));
        assert!(!can_move(Kind::Quote, Status::Sent, Status::Paid));
        assert!(!can_move(Kind::Invoice, Status::Cancelled, Status::Sent));
    }

    #[test]
    fn printable_page_escapes_text() {
        let html = render_html(&doc(Kind::Invoice, "INV-2026-0001"), &Billing { legal_name: "Lumina".into(), ..Default::default() }, true);
        assert!(html.contains("Hôtel &lt;Lyon&gt;"));
        assert!(html.contains("Total TTC"));
        assert!(!html.contains("<script"));
    }
}
