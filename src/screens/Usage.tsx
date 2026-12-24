import { useEffect, useState } from "react";
import { backend, type SaverLevel } from "../backend";
import { DEPARTMENTS } from "../domain/departments";
import type { DepartmentId, UsageSummary } from "../domain/types";
import { useStore } from "../store";
import "./skills.css";
import { t, locale } from "../i18n";

export const LEVELS: { id: SaverLevel; name: string; text: string }[] = [
  { id: "maximum", name: "Maximum saving", text: "Last 3 messages, answers up to about 2,000 tokens." },
  { id: "balanced", name: "Balanced", text: "Last 7 messages, answers up to about 4,000 tokens." },
  { id: "quality", name: "Best quality", text: "Long memory, long answers. Uses the most tokens." },
];

const fmt = (n: number) => n.toLocaleString(locale());

/** Token use and the Token Saver (PRD 13.4, K1–K4). */
export function UsageScreen() {
  const { ai, saveAi, snapshot } = useStore();
  const [data, setData] = useState<UsageSummary | null>(null);
  const [budget, setBudget] = useState<string>(ai?.budget ? String(ai.budget) : "");
  const [note, setNote] = useState<string | null>(null);

  const refresh = () => backend.usage().then(setData, (e: unknown) => setNote(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    void refresh();
  }, [snapshot?.events.length]);

  if (!ai) return null;
  const saved = data ? Math.max(0, data.baseline - data.used) : 0;
  const pct = data && data.baseline > 0 ? Math.round((saved / data.baseline) * 100) : 0;
  const share = data?.budget ? Math.min(100, Math.round((data.used / data.budget) * 100)) : 0;
  const floorName = (k: string) => (k in DEPARTMENTS ? DEPARTMENTS[k as DepartmentId].name : "General");

  const saveBudget = () => {
    const n = Number(budget.replace(/[\s,]/g, ""));
    void saveAi({ budget: budget.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : Math.round(n) });
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Usage")}</h1>
          <p className="muted">{t("Tokens used by this company in the last 30 days, read from")}{" "}<code>.nexart/usage.jsonl</code>.</p>
        </div>
      </header>

      <div className="usage-tiles">
        <div className="card tile">
          <div className="num">{fmt(data?.used ?? 0)}</div>
          <p className="muted small">{t("tokens used · {n} requests", { n: data?.calls ?? 0 })}</p>
        </div>
        <div className="card tile">
          <div className="num">{t("about {n}", { n: fmt(saved) })}</div>
          <p className="muted small">{pct ? t("tokens saved (about {pct}%) by the Token Saver", { pct }) : t("tokens saved by the Token Saver")}</p>
        </div>
        <div className="card tile">
          <div className="num">{data?.cachedCalls ?? 0}</div>
          <p className="muted small">{t("answers from saved copies (0 tokens, nothing sent)")}</p>
        </div>
        <div className="card tile">
          <div className="num">{data?.budget ? `${share}%` : t("No limit")}</div>
          <p className="muted small">{data?.budget ? `of the ${fmt(data.budget)}-token budget` : t("Set a budget below")}</p>
          {data?.budget ? (
            <div className="meter" role="meter" aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} aria-label={t("Budget used")}>
              <span style={{ width: `${share}%` }} />
            </div>
          ) : null}
        </div>
      </div>

      <section className="card tile">
        <h2 className="title">{t("Token Saver")}</h2>
        <div className="saver-levels" role="radiogroup" aria-label={t("Token Saver level")}>
          {LEVELS.map((l) => (
            <label key={l.id} className={`saver-level ${ai.saver === l.id ? "on" : ""}`}>
              <input type="radio" name="saver" checked={ai.saver === l.id} onChange={() => void saveAi({ saver: l.id })} />
              <span>
                <strong>{t(l.name)}</strong>
                <br />
                <span className="muted small">{t(l.text)}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="budget-row">
          <label className="small">
            {t("30-day token budget")}{" "}
            <input inputMode="numeric" placeholder={t("No limit")} value={budget} onChange={(e) => setBudget(e.target.value)} onBlur={saveBudget} onKeyDown={(e) => e.key === "Enter" && saveBudget()} />
          </label>
          <span className="muted small">{t("When it is spent, the app refuses to send until you raise it. The limit is checked in the core, not only on screen.")}</span>
        </div>
        <div className="budget-row">
          <button
            className="btn btn-small"
            onClick={() =>
              backend.cacheClear().then(
                (n) => setNote(`${n} saved ${n === 1 ? "copy" : "copies"} removed. The next requests go to the provider again.`),
                (e: unknown) => setNote(e instanceof Error ? e.message : String(e)),
              )
            }
          >
            {t("Clear saved copies")}
          </button>
          {note && <span className="muted small">{note}</span>}
        </div>
      </section>

      {data && data.calls > 0 && (
        <>
          <h2 className="title">{t("By floor")}</h2>
          <table className="usage-table card">
            <thead>
              <tr>
                <th>{t("Floor")}</th>
                <th className="n">{t("Requests")}</th>
                <th className="n">{t("Tokens")}</th>
              </tr>
            </thead>
            <tbody>
              {data.byDepartment.map((b) => (
                <tr key={b.key}>
                  <td>{floorName(b.key)}</td>
                  <td className="n">{b.calls}</td>
                  <td className="n">{fmt(b.used)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2 className="title">{t("By model")}</h2>
          <table className="usage-table card">
            <thead>
              <tr>
                <th>{t("Model")}</th>
                <th className="n">{t("Requests")}</th>
                <th className="n">{t("Tokens")}</th>
              </tr>
            </thead>
            <tbody>
              {data.byModel.map((b) => (
                <tr key={b.key}>
                  <td>
                    <code>{b.key}</code>
                  </td>
                  <td className="n">{b.calls}</td>
                  <td className="n">{fmt(b.used)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <details className="usage-how">
        <summary>{t("How is this calculated?")}</summary>
        <p className="small">
          <strong>{t("Tokens used")}</strong> {t("are the numbers the provider reported for each request. If a provider did not report them, the request counts as 0 and the floor log says “tokens not reported”.")}
        </p>
        <p className="small">
          <strong>{t("Tokens saved")}</strong> {t("is an estimate. For each request the app also works out about how large it would have been without the Token Saver: every skill of the floor in full, the whole previous answer instead of a short handoff, and no saved copies. It counts about 4 characters per token. The difference between that and what was really used is shown as “about”.")}
        </p>
        <p className="small">
          <strong>{t("Saved copies")}</strong>{t(": the same request to the same model with the same Company Brief and charter is answered from the company folder for up to 7 days. Changing the brief or a charter changes the request, so an old answer is never reused. “Try again” always asks the provider.")}
        </p>
      </details>
    </div>
  );
}
