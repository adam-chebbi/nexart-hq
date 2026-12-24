import { useState } from "react";
import { DEPARTMENTS } from "../domain/departments";
import { useStore } from "../store";
import { doNow, type DoItem } from "../domain/doNow";
import { t, tn, locale } from "../i18n";
import { Count, EmptyState, Icon } from "../ui/kit";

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

      <DoNow />
      <FirstSteps />

      <section className="card brief-col today-done">
        <h2 className="section-h">{t("Done in the last day")}</h2>
        {done.length ? (
          <ul className="plain">
            {done.map((a) => (
              <li key={a.id}>
                <Icon name="check" size={14} /> {a.title} <span className="muted">· {t(DEPARTMENTS[a.departmentId].name)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{t("Nothing finished yet. That's normal on day zero.")}</p>
        )}
        <div className="brief-actions">
          <button className="btn btn-ghost btn-small" onClick={() => selectFloor("ceo", true)}>
            {t("Visit the CEO office")}
          </button>
          <button className="btn btn-ghost btn-small" onClick={() => go("files")}>
            {t("Open the files")}
          </button>
        </div>
      </section>
    </div>
  );
}

/** PRODUCT-REVIEW §2.2: one ranked list of what waits for the owner. */
function DoNow() {
  const { snapshot, go, openAsk } = useStore();
  if (!snapshot) return null;
  const list = doNow(snapshot);
  const run = (item: DoItem) => (item.action.kind === "go" ? go(item.action.screen) : openAsk({ text: item.action.text, departmentId: item.action.departmentId }));
  return (
    <section className="card do-now" aria-labelledby="do-now-h">
      <header className="do-now-head">
        <h2 id="do-now-h" className="section-h">
          {t("Do now")}
        </h2>
        {list.length > 0 && <Count n={list.length} label={tn(list.length, "{n} thing needs you", "{n} things need you")} />}
      </header>
      {list.length ? (
        <ol className="do-list">
          {list.map((item, i) => (
            <li key={item.id} className="do-item">
              <span className={`do-icon ${i === 0 ? "first" : ""}`}>
                <Icon name={item.icon} />
              </span>
              <span className="do-text">{t(item.text, item.vars)}</span>
              <button className={`btn btn-small ${i === 0 ? "btn-primary" : ""}`} onClick={() => run(item)}>
                {t(item.button)}
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState
          icon={<Icon name="check" size={24} />}
          title={t("Nothing needs you right now.")}
          body={t("Your floors keep working on what you asked. Ask for something new with Ctrl K.")}
          action={
            <button className="btn btn-small" onClick={() => openAsk({ text: "", departmentId: null })}>
              {t("Ask your company")}
            </button>
          }
        />
      )}
    </section>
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
