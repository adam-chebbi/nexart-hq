import { useEffect, useState } from "react";
import { backend } from "../backend";
import { AWAY_MS, checkinDue, dayStart, milestones, quiet, reportMarkdown, summarize, type Summary } from "../domain/report";
import { spec } from "../domain/departments";
import { useStore } from "../store";
import { doNow, type DoItem } from "../domain/doNow";
import { loadJob } from "../domain/job";
import { t, tn, locale } from "../i18n";
import { Alert, Count, EmptyState, Field, Icon, Progress, toast } from "../design/kit";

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

      <WhileAway />
      <Unfinished />
      <CheckIn />
      <DoNow />
      <FirstSteps />

      <section className="card brief-col today-done">
        <h2 className="section-h">{t("Done in the last day")}</h2>
        {done.length ? (
          <ul className="plain">
            {done.map((a) => (
              <li key={a.id}>
                <Icon name="check" size={14} /> {a.title} <span className="muted">· {t(spec(a.departmentId).name)}</span>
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
      <Reports evening={now.getHours() >= 17} />
      <Milestones />
    </div>
  );
}

const SEEN = "nexart-hq:last-seen";

/** The counts in one line, only the ones that are not zero. */
function SummaryLine({ x }: { x: Summary }) {
  const parts = [
    x.drafted && tn(x.drafted, "{n} draft prepared", "{n} drafts prepared"),
    x.approved && tn(x.approved, "{n} approved", "{n} approved"),
    x.rejected && tn(x.rejected, "{n} rejected", "{n} rejected"),
    x.published && tn(x.published, "{n} post published", "{n} posts published"),
    x.aiCalls && tn(x.aiCalls, "{n} AI request", "{n} AI requests"),
  ].filter(Boolean);
  return <p>{parts.join(" · ")}</p>;
}

/** PRD 15: what happened since the owner last looked. Only real events. */
function WhileAway() {
  const { snapshot } = useStore();
  const [since] = useState<number | null>(() => {
    try {
      const v = Number(localStorage.getItem(SEEN));
      return v > 0 ? v : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    const save = () => {
      try {
        localStorage.setItem(SEEN, String(Date.now()));
      } catch {
        /* not remembered */
      }
    };
    save();
    window.addEventListener("beforeunload", save);
    return () => window.removeEventListener("beforeunload", save);
  }, []);
  if (!snapshot || since == null || Date.now() - since < AWAY_MS) return null;
  const x = summarize(snapshot, since);
  if (quiet(x)) return null;
  return (
    <section className="card while-away" aria-label={t("While you were away")}>
      <h2 className="section-h">{t("While you were away")}</h2>
      <p className="muted small">{t("Since {when}", { when: new Date(since).toLocaleString(locale(), { weekday: "long", hour: "2-digit", minute: "2-digit" }) })}</p>
      <SummaryLine x={x} />
    </section>
  );
}

/** PRD 15: an evening report and a weekly report, filed by the CEO floor. */
function Reports({ evening }: { evening: boolean }) {
  const { snapshot, addDraft } = useStore();
  if (!snapshot) return null;
  const today = summarize(snapshot, dayStart());
  const file = async (kind: "day" | "week") => {
    const r = reportMarkdown(snapshot, kind);
    await addDraft({ departmentId: "ceo", title: r.title, reason: t("You asked for the report. Counted from the activity log, with no AI."), affects: t("Only you."), content: r.content, canUndo: true, kind: `doc:ceo:${kind}-report` });
    toast(t("The report is on the Approvals desk."), "success");
  };
  return (
    <section className="card brief-col" aria-label={t("Reports")}>
      <h2 className="section-h">{evening ? t("Evening report") : t("Today so far")}</h2>
      {quiet(today) ? <p className="muted">{t("A quiet day so far: nothing prepared or decided.")}</p> : <SummaryLine x={today} />}
      {today.waiting > 0 && <p className="muted small">{tn(today.waiting, "{n} draft waits for tomorrow.", "{n} drafts wait for tomorrow.")}</p>}
      <div className="brief-actions">
        <button className="btn btn-small" onClick={() => void file("day")}>
          {t("File today's report")}
        </button>
        <button className="btn btn-ghost btn-small" onClick={() => void file("week")}>
          {t("File the weekly report")}
        </button>
      </div>
    </section>
  );
}

/** PRD 15: real firsts, with the day they happened. */
function Milestones() {
  const { snapshot } = useStore();
  if (!snapshot) return null;
  const list = milestones(snapshot);
  return (
    <section className="card brief-col" aria-label={t("Milestones")}>
      <h2 className="section-h">{t("Milestones")}</h2>
      <ol className="plain milestones">
        {list.map((m) => (
          <li key={m.id}>
            <Icon name="success" size={14} /> {t(m.label)} <span className="muted small">· {new Date(m.at).toLocaleDateString(locale(), { day: "numeric", month: "short" })}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** PRD D4: a request the app was closed in the middle of, or that was never kept. */
function Unfinished() {
  const { snapshot, ask, openAsk } = useStore();
  const name = snapshot?.state.profile.name;
  const job = name && !ask ? loadJob(name) : null;
  if (!job) return null;
  return (
    <Alert tone="info" title={job.finished ? t("A request you did not keep") : t("Unfinished request")}>
      <p>“{job.text.trim().slice(0, 160)}”</p>
      <div className="brief-actions">
        <button className="btn btn-primary btn-small" onClick={() => openAsk({ text: "", departmentId: null })}>
          {t("Open it")}
        </button>
      </div>
    </Alert>
  );
}

/** PRD N12: after 7 and 30 days, two questions. Answers go to the CEO floor's memory. */
function CheckIn() {
  const { snapshot, apply } = useStore();
  const [changed, setChanged] = useState("");
  const [stop, setStop] = useState("");
  if (!snapshot) return null;
  const due = checkinDue(snapshot);
  if (!due || !snapshot.state.departments.some((d) => d.id === "ceo")) return null;
  const save = async (skip: boolean) => {
    const lines = [...(snapshot.memory?.ceo ?? [])];
    if (skip) lines.push(`Check-in day ${due}: skipped.`);
    else {
      if (changed.trim()) lines.push(`Check-in day ${due}, what changed: ${changed.trim()}`);
      if (stop.trim()) lines.push(`Check-in day ${due}, stop doing: ${stop.trim()}`);
      if (!changed.trim() && !stop.trim()) lines.push(`Check-in day ${due}: nothing to change.`);
    }
    if (await apply(() => backend.setMemory("ceo", lines))) toast(t("Thank you. The CEO floor will keep this in mind."), "success");
  };
  return (
    <section className="card checkin" aria-label={t("Check-in")}>
      <Alert tone="info" title={due === 7 ? t("One week in: a short check-in") : t("One month in: a short check-in")}>
        {t("Two questions. Your answers go to the CEO floor's memory, which you can edit any time.")}
      </Alert>
      <Field label={t("What changed for the company?")}>
        <textarea rows={2} value={changed} onChange={(e) => setChanged(e.target.value)} />
      </Field>
      <Field label={t("What should I stop doing?")}>
        <textarea rows={2} value={stop} onChange={(e) => setStop(e.target.value)} />
      </Field>
      <div className="brief-actions">
        <button className="btn btn-primary btn-small" onClick={() => void save(false)}>
          {t("Save")}
        </button>
        <button className="btn btn-ghost btn-small" onClick={() => void save(true)}>
          {t("Not now")}
        </button>
      </div>
    </section>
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
      <Progress value={steps.length - left} max={steps.length} label={t("First steps")} />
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
