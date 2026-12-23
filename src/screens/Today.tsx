import { DEPARTMENTS } from "../domain/departments";
import { useStore, waiting } from "../store";
import { t } from "../i18n";

function greeting(h: number) {
  if (h < 5) return t("Working late");
  if (h < 12) return t("Good morning");
  if (h < 18) return t("Good afternoon");
  return t("Good evening");
}

/** The morning brief (PRD 7.2, 15): what was done, what needs you, today's top three. */
export function TodayScreen() {
  const { snapshot, go, selectFloor } = useStore();
  if (!snapshot) return null;

  const dayAgo = Date.now() - 24 * 3600 * 1000;
  const done = snapshot.state.approvals.filter((a) => a.status === "approved" && (a.decidedAt ?? 0) > dayAgo);
  const needs = waiting(snapshot);
  const top = needs.slice(0, 3);
  const name = snapshot.state.profile.name || "your company";
  const now = new Date();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="muted">{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="title page-title">
            {t("{greeting}. Here is {name} today.", { greeting: greeting(now.getHours()), name })}
          </h1>
        </div>
      </header>

      <div className="brief">
        <section className="card brief-col">
          <h2 className="section-h">{t("Done in the last day")}</h2>
          {done.length ? (
            <ul className="plain">
              {done.map((a) => (
                <li key={a.id}>
                  ✓ {a.title} <span className="muted">· {t(DEPARTMENTS[a.departmentId].name)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("Nothing finished yet. That's normal on day zero.")}</p>
          )}
        </section>

        <section className="card brief-col">
          <h2 className="section-h">{t("Needs you")}</h2>
          {needs.length ? (
            <p>
              <span className="badge">{needs.length}</span> {needs.length === 1 ? t("item is waiting on your Approvals desk.") : t("items are waiting on your Approvals desk.")}
            </p>
          ) : (
            <p className="muted">{t("Nothing. The desk is clear.")}</p>
          )}
        </section>

        <section className="card brief-col brief-top">
          <h2 className="section-h">{t("Today's top three")}</h2>
          {top.length ? (
            <ol>
              {top.map((a) => (
                <li key={a.id}>
                  {t("Check")}{" "}<strong>{a.title}</strong> <span className="muted">· {t(DEPARTMENTS[a.departmentId].name)}</span>
                </li>
              ))}
            </ol>
          ) : (
            <ol>
              <li>{t("Open the files your floors produced and fill in the [brackets].")}</li>
              <li>{t("Step into a floor and read its charter.")}</li>
              <li>{t("Ask your company for something with")}{" "}<kbd>Ctrl K</kbd>{t(". With an AI provider connected, the right floor prepares it.")}</li>
            </ol>
          )}
          <div className="brief-actions">
            {top.length ? (
              <button className="btn btn-primary" onClick={() => go("approvals")}>
                {t("Start with the first one")}
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => go("files")}>
                {t("Open the files")}
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => selectFloor("ceo", true)}>
              {t("Visit the CEO office")}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
