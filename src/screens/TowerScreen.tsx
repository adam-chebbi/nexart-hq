import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { backend } from "../backend";
import { DEPARTMENTS, FLOOR_ORDER, buildDepartment } from "../domain/departments";
import type { Department, DepartmentId } from "../domain/types";
import { agentState, approvalsFor, floors as floorsOf, skillsFor, useStore, waiting, type AgentState } from "../store";
import { useTheme } from "../ui/brand";
import { ApprovalCard } from "./Approvals";
import { Pill, confirmAction, type Tone } from "../design/kit";
import { t, tn, locale } from "../i18n";

// The 3D scene is the heaviest part of the app; load it only when shown (PRD 17.1).
const TowerScene = lazy(() => import("../tower/TowerScene").then((m) => ({ default: m.TowerScene })));

const STATE_LABEL: Record<AgentState, string> = {
  working: "Working",
  waiting: "Waiting for you",
  done: "Done",
  resting: "Resting",
};

/** Sunrise only for "needs you" (PRD 9.4). */
const STATE_TONE: Record<AgentState, Tone> = { working: "info", waiting: "accent", done: "success", resting: "neutral" };

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return;
    const fn = () => setReduced(mq.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return reduced;
}

export function TowerScreen() {
  const { snapshot, floor, inside, simpleView, justOpened, selectFloor, stepOut, working, risen } = useStore();
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const list = floorsOf(snapshot);
  const states = useMemo(() => Object.fromEntries(list.map((f) => [f.id, agentState(snapshot, f.id, working)])), [list, snapshot, working]);

  // T1: Esc steps out.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && inside) stepOut();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inside, stepOut]);

  const current = list.find((f) => f.id === floor) ?? null;

  // A new floor rises once; afterwards it simply stands.
  useEffect(() => {
    if (!risen) return;
    const t = setTimeout(() => useStore.setState({ risen: null }), 1600);
    return () => clearTimeout(t);
  }, [risen]);

  return (
    <div className="tower">
      <div className="tower-stage">
        {simpleView ? (
          <SimpleTower floors={list} states={states} selected={floor} onSelect={(id) => selectFloor(id, true)} />
        ) : (
          <Suspense fallback={<div className="tower-loading muted">{t("Raising the building…")}</div>}>
            <TowerScene
              floors={list}
              states={states}
              selected={floor}
              inside={inside}
              rising={justOpened}
              risen={risen}
              light={theme === "light"}
              reducedMotion={reducedMotion}
              onSelect={(id) => selectFloor(id)}
              onStepIn={(id) => selectFloor(id, true)}
            />
            <p className="tower-hint muted small" aria-hidden>
              {t("Drag to turn · scroll to ride · click to step in")}
            </p>
          </Suspense>
        )}
        {justOpened && !simpleView && <MovingIn floors={list} reducedMotion={reducedMotion} />}
        {risen && !justOpened && <NewFloorCaption id={risen} />}
        {inside && current && <Office dept={current} state={states[current.id]} onClose={stepOut} />}
      </div>
      <FloorRail floors={list} states={states} selected={floor} />
    </div>
  );
}

/** "Marketing is moving in." One line per floor as the building rises (PRD 7.1 step 5). */
function MovingIn({ floors, reducedMotion }: { floors: Department[]; reducedMotion: boolean }) {
  const order = [...floors].reverse();
  const settle = useStore((s) => s.settle);
  const [i, setI] = useState(reducedMotion ? order.length : 0);
  useEffect(() => {
    if (i >= order.length + 2) {
      settle();
      return;
    }
    const t = setTimeout(() => setI((x) => x + 1), 450);
    return () => clearTimeout(t);
  }, [i, order.length]);
  if (i >= order.length + 2) return null;
  const text = i < order.length ? t("{floor} is moving in.", { floor: t(order[i].name) }) : t("Your company is open.");
  return (
    <div className="moving-in title" role="status">
      {text}
    </div>
  );
}

/** T2: floor rail with names and a badge for waiting approvals. Fully keyboard-usable. */
function FloorRail({ floors, states, selected }: { floors: Department[]; states: Record<string, AgentState>; selected: DepartmentId | null }) {
  const { snapshot, selectFloor } = useStore();
  return (
    <nav className="rail" aria-label={t("Floors")}>
      <ol>
        {floors.map((f, i) => {
          const n = waiting(snapshot, f.id).length;
          return (
            <li key={f.id}>
              <button
                className={`rail-item ${selected === f.id ? "on" : ""} ${states[f.id]}`}
                aria-current={selected === f.id ? "true" : undefined}
                onClick={() => selectFloor(f.id, selected === f.id)}
                onDoubleClick={() => selectFloor(f.id, true)}
                aria-label={`${t("Floor {n}", { n: floors.length - i })}, ${t(f.name)}, ${t(STATE_LABEL[states[f.id]])}${n ? `, ${t("{n} waiting", { n })}` : ""}`}
              >
                <span className="rail-n">{floors.length - i}</span>
                <span className="rail-name">{t(DEPARTMENTS[f.id].short)}</span>
                {n > 0 && <span className="badge">{n}</span>}
              </button>
            </li>
          );
        })}
      </ol>
      <AddFloor />
    </nav>
  );
}

function NewFloorCaption({ id }: { id: DepartmentId }) {
  const { snapshot } = useStore();
  const n = skillsFor(snapshot, id).length;
  return (
    <div className="moving-in title" role="status">
      {n ? tn(n, "{floor} is moving in with {n} skill.", "{floor} is moving in with {n} skills.", { floor: t(DEPARTMENTS[id].name) }) : t("{floor} is moving in.", { floor: t(DEPARTMENTS[id].name) })}
    </div>
  );
}

/** PRD D1: open a floor the company did not start with. */
function AddFloor() {
  const { snapshot, addFloor } = useStore();
  const [open, setOpen] = useState(false);
  if (!snapshot) return null;
  const have = new Set(snapshot.state.departments.map((d) => d.id));
  const missing = FLOOR_ORDER.filter((id) => !have.has(id));
  if (!missing.length) return null;
  return (
    <div className="rail-add-wrap">
      <button className="rail-add" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t("+ Floor")}
      </button>
      {open && (
        <ul className="rail-menu" role="menu" aria-label={t("Open a floor")}>
          {missing.map((id) => (
            <li key={id}>
              <button
                role="menuitem"
                title={t(DEPARTMENTS[id].mission)}
                onClick={() => {
                  setOpen(false);
                  void addFloor(buildDepartment(id, snapshot.state.profile));
                }}
              >
                + {t(DEPARTMENTS[id].short)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** T8: a complete 2D version with the same functions. */
function SimpleTower({ floors, states, selected, onSelect }: { floors: Department[]; states: Record<string, AgentState>; selected: DepartmentId | null; onSelect(id: DepartmentId): void }) {
  const { snapshot } = useStore();
  return (
    <div className="simple">
      {floors.map((f, i) => {
        const n = waiting(snapshot, f.id).length;
        return (
          <button key={f.id} className={`simple-floor ${states[f.id]} ${selected === f.id ? "on" : ""}`} onClick={() => onSelect(f.id)}>
            <span className="simple-n">{floors.length - i}</span>
            <span className="simple-main">
              <strong>{t(f.name)}</strong>
              <span className="muted small">
                {t(f.lead)} · {t(STATE_LABEL[states[f.id]])}
              </span>
            </span>
            {n > 0 && <span className="badge">{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Inside a floor: the agent, what it is doing, why, and the work on its desk (T6). */
function Office({ dept, state, onClose }: { dept: Department; state: AgentState; onClose(): void }) {
  const { snapshot, openAsk, apply } = useStore();
  const spec = DEPARTMENTS[dept.id];
  const items = approvalsFor(snapshot, dept.id);
  const open = items.filter((a) => a.status === "waiting");
  const done = items.filter((a) => a.status === "approved");
  const log = (snapshot?.events ?? []).filter((e) => e.departmentId === dept.id).slice(-5).reverse();

  return (
    <aside className="drawer office" aria-label={t("{floor} office", { floor: t(dept.name) })}>
      <header className="office-head">
        <div>
          <h2 className="title">{t(dept.name)}</h2>
          <p className="muted">
            {t(dept.lead)} · <Pill tone={STATE_TONE[state]}>{t(STATE_LABEL[state])}</Pill>
          </p>
        </div>
        <button className="btn btn-ghost btn-small" onClick={onClose}>
          {t("Step out")}{" "}<kbd>Esc</kbd>
        </button>
      </header>
      <div className="office-body">
        <p>{t(spec.mission)}</p>
        {dept.id !== "board" && (
          <button className="btn btn-primary office-job" onClick={() => openAsk({ text: "", departmentId: dept.id })}>
            {dept.lead === "You" ? t("Give this floor a job") : t("Give the {lead} a job", { lead: t(dept.lead) })}
          </button>
        )}
        {dept.id === "board" ? (
          <p className="muted">{t("This is your floor. Decisions you make on the Approvals desk are recorded here and in board/decisions.md.")}</p>
        ) : (
          <p className="muted small">{t("Always asks you before: {what}", { what: t(spec.needsApproval).toLowerCase() })}</p>
        )}

        {open.length > 0 && (
          <section>
            <h3 className="section-h">{t("On the desk, waiting for you")}</h3>
            {open.map((a) => (
              <ApprovalCard key={a.id} approval={a} compact />
            ))}
          </section>
        )}
        {done.length > 0 && (
          <section>
            <h3 className="section-h">{t("Done")}</h3>
            <ul className="plain">
              {done.map((a) => (
                <li key={a.id}>✓ {a.title}</li>
              ))}
            </ul>
          </section>
        )}
        {open.length === 0 && done.length === 0 && dept.id !== "board" && <p className="muted">{t("Nothing on this desk yet.")}</p>}

        {dept.id !== "board" && skillsFor(snapshot, dept.id).length > 0 && (
          <section>
            <h3 className="section-h">{t("Skills")}</h3>
            <ul className="plain small">
              {skillsFor(snapshot, dept.id).map((k) => (
                <li key={k.id} title={k.description}>
                  • {k.title}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3 className="section-h">{t("Log")}</h3>
          <ul className="plain small muted">
            {log.map((e) => (
              <li key={e.id}>
                {new Date(e.at).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })} · {e.summary}
              </li>
            ))}
          </ul>
        </section>
        {dept.id !== "board" && dept.id !== "ceo" && (
          <button
            className="btn btn-ghost btn-small"
            onClick={async () => {
              if (await confirmAction({ title: t("Close the {floor} floor?", { floor: t(dept.name) }), body: t("Close the {floor} floor? Its folder and approved work stay on disk, and you can open it again.", { floor: t(dept.name) }), confirm: t("Close the floor") })) {
                onClose();
                void apply(() => backend.removeFloor(dept.id));
              }
            }}
          >
            {t("Close this floor")}
          </button>
        )}
      </div>
    </aside>
  );
}
