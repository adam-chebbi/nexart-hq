import { useState } from "react";
import { backend } from "../backend";
import { CURRENCIES, STAGES, TEAMS, TIME_EATERS, UNDECIDED, adaptiveQuestions } from "../domain/onboarding";
import { companyBrief } from "../domain/starter";
import type { Profile } from "../domain/types";
import { useStore } from "../store";
import { Alert, Field, FormGrid, confirmAction, toast } from "../design/kit";
import { t } from "../i18n";

const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

/** PRD N11: Settings → My company. The onboarding answers and the brief, editable at any time. */
export function MyCompany() {
  const { snapshot, apply } = useStore();
  const [p, setP] = useState<Profile | null>(snapshot?.state.profile ?? null);
  const [brief, setBrief] = useState(snapshot?.brief ?? "");
  if (!snapshot || !p) return <p className="muted">{t("Open a company first.")}</p>;
  const set = (patch: Partial<Profile>) => setP({ ...p, ...patch });
  const floors = snapshot.state.departments.map((d) => d.id);
  const changed = JSON.stringify(p) !== JSON.stringify(snapshot.state.profile) || brief !== snapshot.brief;

  return (
    <>
      <section className="card settings-block">
        <h2 className="section-h">{t("My company")}</h2>
        <p className="muted small">{t("What you told Nexart HQ when the company opened. Change anything; the floors read the Company Brief below.")}</p>
        <FormGrid>
          <Field label={t("Company name")}>
            <input value={p.name ?? ""} maxLength={60} onChange={(e) => set({ name: e.target.value || null })} />
          </Field>
          <Field label={t("Currency")}>
            <select value={p.currency} onChange={(e) => set({ currency: e.target.value })}>
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label={t("What are we building?")} wide>
            <textarea rows={2} maxLength={280} value={p.sentence} onChange={(e) => set({ sentence: e.target.value })} />
          </Field>
          <Field label={t("Where are you now?")}>
            <select value={p.stage ?? ""} onChange={(e) => set({ stage: (e.target.value || null) as Profile["stage"] })}>
              <option value="">{t("I don't know yet")}</option>
              {STAGES.map((c) => (
                <option key={c.value} value={c.value}>
                  {t(c.label)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("Who works with you?")}>
            <select value={p.team ?? ""} onChange={(e) => set({ team: (e.target.value || null) as Profile["team"] })}>
              <option value="">{t("I don't know yet")}</option>
              {TEAMS.map((c) => (
                <option key={c.value} value={c.value}>
                  {t(c.label)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("What takes most of your time?")} wide>
            <span className="chips">
              {TIME_EATERS.map((c) => {
                const on = p.timeEaters.includes(c.value);
                return (
                  <button key={c.value} type="button" className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => set({ timeEaters: on ? p.timeEaters.filter((x) => x !== c.value) : [...p.timeEaters, c.value].slice(-3) })}>
                    {t(c.label)}
                  </button>
                );
              })}
            </span>
          </Field>
          {adaptiveQuestions(p).map((q) => (
            <Field key={q.id} label={t(q.question)} hint={t(q.why)}>
              <input
                list={`q-${q.id}`}
                value={p.details[q.id] === UNDECIDED ? t("I don't know yet") : (p.details[q.id] ?? "")}
                onChange={(e) => set({ details: { ...p.details, [q.id]: e.target.value === t("I don't know yet") ? UNDECIDED : e.target.value } })}
              />
              <datalist id={`q-${q.id}`}>
                {[...q.choices, "I don't know yet"].map((c) => (
                  <option key={c} value={t(c)} />
                ))}
              </datalist>
            </Field>
          ))}
        </FormGrid>
      </section>

      <section className="card settings-block">
        <h2 className="section-h">{t("Company Brief")}</h2>
        <p className="muted small">{t("company.md: the short text every floor reads instead of your whole history. Keep it short; it is sent with each request.")}</p>
        <textarea className="brief-edit" rows={14} value={brief} onChange={(e) => setBrief(e.target.value)} aria-label={t("Company Brief")} />
        <div className="settings-row">
          <button className="btn" onClick={() => setBrief(companyBrief(p, floors))}>
            {t("Rewrite it from my answers")}
          </button>
          <button
            className="btn btn-primary"
            disabled={!changed}
            onClick={async () => {
              if (await apply(() => backend.updateCompany(p, brief))) toast(t("Saved. The floors use it from the next request."), "success");
            }}
          >
            {t("Save")}
          </button>
          <button className="btn btn-ghost" onClick={() => useStore.setState({ tour: 0, screen: "tower", inside: false })}>
            {t("Take the Tower tour")}
          </button>
        </div>
      </section>
    </>
  );
}

/** PRD 14.5: export everything as normal files; delete everything with one action. */
export function YourData() {
  const { snapshot, closeCompany } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  if (!snapshot) return null;
  const folder = snapshot.root.split(/[\\/]/).pop()?.replace("(browser preview) ", "") ?? "";
  return (
    <section className="card settings-block">
      <h2 className="section-h">{t("Your data")}</h2>
      <p className="muted small">{t("No account and no tracking. Everything lives in your company folder.")}</p>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="settings-row">
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const where = await backend.exportEverything();
              toast(t("Exported to {where}", { where }), "success");
            } catch (e) {
              setError(message(e));
            }
            setBusy(false);
          }}
        >
          {t("Export everything")}
        </button>
        <span className="muted small">{t("A folder of Markdown files and CSV tables, next to the company folder. It has no password.")}</span>
      </div>
      <Field label={t("To delete everything, type the folder name: {name}", { name: folder })}>
        <span className="memory-edit">
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          <button
            className="btn btn-danger"
            disabled={typed.trim() !== folder}
            onClick={async () => {
              if (!(await confirmAction({ title: t("Delete everything?"), body: t("The whole company folder, its files, records and backups are deleted from this computer. This cannot be undone. AI keys stay in the system vault until you remove them."), confirm: t("Delete everything"), tone: "danger" }))) return;
              try {
                await backend.deleteEverything(typed);
                await closeCompany();
              } catch (e) {
                setError(message(e));
              }
            }}
          >
            {t("Delete everything")}
          </button>
        </span>
      </Field>
    </section>
  );
}
