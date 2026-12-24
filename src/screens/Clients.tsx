import { useState } from "react";
import { backend } from "../backend";
import { CATEGORIES, COUNTRIES } from "../domain/clients";
import type { Lead, LeadStatus } from "../domain/types";
import { fmtDate, t, tn } from "../i18n";
import { useStore } from "../store";
import { openLink } from "../ui/links";
import { confirmAction } from "../ui/kit";
import "./social.css";

// Known messages are translated; others (from providers or the system) are shown as they come.
const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

const STATUS: { id: LeadStatus; label: string }[] = [
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "replied", label: "Replied" },
  { id: "client", label: "Client" },
  { id: "no", label: "Not interested" },
];

/** Find potential clients (PRD 10.6): open data, a source for every fact. */
export function ClientsScreen() {
  const { snapshot, apply, openAsk } = useStore();
  const [category, setCategory] = useState("dentist");
  const [place, setPlace] = useState("");
  const [country, setCountry] = useState(snapshot?.state.profile.language === "fr" ? "FR" : "");
  const [withoutWebsite, setWithoutWebsite] = useState(false);
  const [found, setFound] = useState<Lead[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<LeadStatus | "all">("all");

  if (!snapshot) return null;
  const saved = snapshot.state.leads ?? [];
  const rule = COUNTRIES.find((c) => c.code === country) ?? COUNTRIES[COUNTRIES.length - 1];
  const label = (id: string) => t(CATEGORIES.find((c) => c.id === id)?.label ?? id);

  const search = async () => {
    setBusy(true);
    setError(null);
    setFound(null);
    try {
      setFound(await backend.clientsSearch({ category, place, country: country || null, withoutWebsite, limit: 50 }));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };

  const draft = (l: Lead) => {
    const facts = [
      `Business: ${l.name} (${label(l.category)})`,
      l.address && `Address: ${l.address}`,
      l.website ? `Website: ${l.website}` : "Website: none listed",
      `Source: ${l.source} ${l.sourceUrl}, fetched ${fmtDate(l.fetchedAt)}`,
    ]
      .filter(Boolean)
      .join("\n");
    openAsk({ text: `Write a first message to this business, using the "First message to a new business" method if you have it.\n\n${facts}`, departmentId: "sales" });
  };

  const shown = saved.filter((l) => filter === "all" || l.status === filter);

  return (
    <div className="page clients">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Find clients")}</h1>
          <p className="muted">{t("Businesses from OpenStreetMap, an open map made by volunteers. Only public business details; every fact keeps its source and date.")}</p>
        </div>
      </header>

      <form
        className="card search-form"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <label className="field">
          <span className="small">{t("Kind of business")}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {t(c.label)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="small">{t("City or area")}</span>
          <input value={place} onChange={(e) => setPlace(e.target.value)} placeholder={t("Lyon")} />
        </label>
        <label className="field">
          <span className="small">{t("Country")}</span>
          <select value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map((c) => (
              <option key={c.code || "other"} value={c.code}>
                {t(c.name)}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-primary" disabled={busy || !place.trim() || backend.kind !== "desktop"}>
          {busy ? t("Searching…") : t("Search")}
        </button>
        <label className="check small" style={{ gridColumn: "1 / -1" }}>
          <input type="checkbox" checked={withoutWebsite} onChange={(e) => setWithoutWebsite(e.target.checked)} />
          {t("Only businesses with no website listed (they may need one)")}
        </label>
      </form>

      <div className="rule-box small">
        <strong>{t("Contact rules: {country}", { country: t(rule.name) })}</strong> {t(rule.rule)}{" "}
        <span className="muted">{t("General information, not legal advice. Rules change; check before a campaign.")}</span>
      </div>

      {error && (
        <p className="panel-warn small" role="alert">
          {error}
        </p>
      )}

      {found && (
        <section>
          <div className="week-bar">
            <h2 className="title">{tn(found.length, "{n} business found", "{n} businesses found")}</h2>
            <span className="spacer" />
            <button className="btn btn-primary btn-small" disabled={!found.length} onClick={() => void apply(() => backend.clientsSave(found)).then((ok) => ok && setFound(null))}>
              {t("Save all to the list")}
            </button>
          </div>
          <LeadTable leads={found} label={label} />
          <p className="muted small">{t("Data © OpenStreetMap contributors, available under the Open Database License (ODbL).")}</p>
        </section>
      )}

      <section>
        <div className="week-bar">
          <h2 className="title">{t("Your list")}</h2>
          <span className="muted small">{tn(saved.length, "{n} business", "{n} businesses")}</span>
          <span className="spacer" />
          <select value={filter} onChange={(e) => setFilter(e.target.value as LeadStatus | "all")} aria-label={t("Filter")}>
            <option value="all">{t("All")}</option>
            {STATUS.map((s) => (
              <option key={s.id} value={s.id}>
                {t(s.label)}
              </option>
            ))}
          </select>
        </div>
        {shown.length ? (
          <LeadTable
            leads={shown}
            label={label}
            actions={(l) =>
              l.optedOut ? (
                <span className="small muted">{t("Asked not to be contacted. This is permanent.")}</span>
              ) : (
                <div className="variant-actions">
                  <select
                    value={l.status}
                    aria-label={t("Status")}
                    onChange={(e) => void apply(() => backend.clientsUpdate(l.id, e.target.value as LeadStatus, l.notes))}
                  >
                    {STATUS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {t(s.label)}
                      </option>
                    ))}
                  </select>
                  <button className="btn btn-small" onClick={() => draft(l)}>
                    {t("Draft a message")}
                  </button>
                  <button
                    className="btn btn-small btn-ghost"
                    onClick={async () => {
                      const ok = await confirmAction({ title: t("Never contact {name}?", { name: l.name }), body: t("Mark {name} as never to contact again? This cannot be undone.", { name: l.name }), confirm: t("Opt out"), tone: "danger" });
                      if (ok) void apply(() => backend.clientsOptOut(l.id));
                    }}
                  >
                    {t("Opt out")}
                  </button>
                </div>
              )
            }
          />
        ) : (
          <p className="muted">{t("No businesses saved yet. Search above, then save the ones you want.")}</p>
        )}
      </section>
    </div>
  );
}

function LeadTable({ leads, label, actions }: { leads: Lead[]; label(id: string): string; actions?(l: Lead): React.ReactNode }) {
  const unknown = <span className="muted">{t("unknown")}</span>;
  return (
    <table className="usage-table card leads-table">
      <thead>
        <tr>
          <th>{t("Business")}</th>
          <th>{t("Contact")}</th>
          <th>{t("Source")}</th>
          {actions && <th>{t("Next step")}</th>}
        </tr>
      </thead>
      <tbody>
        {leads.map((l) => (
          <tr key={l.id}>
            <td>
              <strong>{l.name}</strong>
              <br />
              <span className="small muted">
                {label(l.category)} · {l.address ?? t("address unknown")}
              </span>
            </td>
            <td className="small">
              {t("Phone")}: {l.phone ?? unknown}
              <br />
              {t("Email")}: {l.email ?? unknown}
              <br />
              {t("Website")}:{" "}
              {l.website ? (
                <button className="link" onClick={() => openLink(l.website!.startsWith("http") ? l.website!.replace(/^http:/, "https:") : `https://${l.website}`)}>
                  {l.website.replace(/^https?:\/\//, "")}
                </button>
              ) : (
                <span className="muted">{t("none listed")}</span>
              )}
            </td>
            <td className="lead-source muted">
              <button className="link" onClick={() => openLink(l.sourceUrl)}>
                {l.source}
              </button>
              <br />
              {t("fetched {date}", { date: fmtDate(l.fetchedAt) })}
            </td>
            {actions && <td>{actions(l)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
