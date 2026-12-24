import { useState } from "react";
import { DEPARTMENTS } from "../domain/departments";
import { useStore, waiting } from "../store";
import { warnings } from "../domain/finance";
import { t, locale } from "../i18n";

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
          <p className="muted">{now.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="title page-title">
            {t("{greeting}. Here is {name} today.", { greeting: greeting(now.getHours()), name })}
          </h1>
        </div>
      </header>

      <FirstSteps />
      <HeadsUp />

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

const STEPS_HIDDEN = "nexart-hq:first-steps-hidden";

/** STRATEGY §3.1: progress you can see, gone once it is done. */
function FirstSteps() {
  const { snapshot, ai, go, openAiSetup, openAsk } = useStore();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(STEPS_HIDDEN) === "1";
    } catch {
      return false;
    }
  });
  if (!snapshot || hidden) return null;
  const state = snapshot.state;
  const steps: { done: boolean; label: string; action?: { label: string; run(): void } }[] = [
    { done: true, label: t("Company Brief written") },
    { done: !!(ai?.provider && ai.keys[ai.provider]), label: t("Connect a free AI key"), action: { label: t("2 minutes"), run: () => openAiSetup(true) } },
    { done: state.approvals.some((a) => a.status === "approved"), label: t("Approve your first piece of work"), action: { label: t("Open the desk"), run: () => go("approvals") } },
    { done: (state.posts ?? []).length > 0, label: t("Plan your first post"), action: { label: t("Social Desk"), run: () => go("social") } },
    { done: (state.leads ?? []).length > 0, label: t("Save a first potential client"), action: { label: t("Find clients"), run: () => go("clients") } },
    { done: state.approvals.some((a) => a.source), label: t("Ask your company for something"), action: { label: t("Ask"), run: () => openAsk({ text: "", departmentId: null }) } },
  ];
  const left = steps.filter((s) => !s.done).length;
  if (left === 0) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(STEPS_HIDDEN, "1");
    } catch {
      /* shown again next time */
    }
  };
  return (
    <section className="card first-steps" aria-label={t("First steps")}>
      <header className="first-steps-head">
        <h2 className="section-h">{t("First steps · {done} of {all}", { done: steps.length - left, all: steps.length })}</h2>
        <button className="btn btn-ghost btn-small" onClick={hide}>
          {t("Hide")}
        </button>
      </header>
      <div className="first-steps-bar" aria-hidden>
        <span style={{ width: `${((steps.length - left) / steps.length) * 100}%` }} />
      </div>
      <ul className="plain first-steps-list">
        {steps.map((s) => (
          <li key={s.label} className={s.done ? "done" : ""}>
            <span aria-hidden>{s.done ? "✓" : "○"}</span> {s.label}
            {!s.done && s.action && (
              <button className="link small" onClick={s.action.run}>
                {s.action.label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** STRATEGY §4.1: real signals from local data, never invented. */
function HeadsUp() {
  const { snapshot, go } = useStore();
  if (!snapshot) return null;
  const list = warnings(snapshot);
  if (!list.length) return null;
  return (
    <section className="card heads-up" aria-label={t("Heads-up")}>
      <h2 className="section-h">{t("Heads-up")}</h2>
      <ul className="plain">
        {list.slice(0, 6).map((w) => (
          <li key={w.id}>
            <span aria-hidden>⚑</span> {t(w.text, w.vars)}{" "}
            <button className="link small" onClick={() => go(w.screen)}>
              {t("Open")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
