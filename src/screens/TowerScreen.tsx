import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { STATE_LABEL, STATE_TONE } from "./labels";
import { backend } from "../backend";
import { FLOOR_ORDER, TRUST_HELP, TRUST_NAMES, buildCustom, buildDepartment, spec } from "../domain/departments";
import { FLOOR_PROMPT, kindLabel, parseFloor, proposeFloor } from "../domain/floors";
import type { Department, DepartmentId, FloorAi, FloorSpec, TrustLevel } from "../domain/types";
import { PROVIDERS } from "../domain/providers";
import { milestones } from "../domain/report";
import { agentState, approvalsFor, floors as floorsOf, skillsFor, useStore, waiting, type AgentState } from "../store";
import { useTheme } from "../ui/brand";
import { ApprovalCard } from "./Approvals";
import { Alert, Field, FormGrid, Icon, Modal, Pill, confirmAction, toast } from "../design/kit";
import { t, tn, locale } from "../i18n";
import { CityPanel, DecorPanel, LobbyPanel, TimelapseBar, TowerTools, companyOf, giveFile, packOf, startTimelapse, useDecor, type Timelapse } from "./TowerExtras";

// The 3D scene is the heaviest part of the app; load it only when shown (PRD 17.1).
const TowerScene = lazy(() => import("../tower/TowerScene").then((m) => ({ default: m.TowerScene })));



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
  const { snapshot, floor, inside, simpleView, justOpened, selectFloor, stepOut, working, workingOn, risen, blocked } = useStore();
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const list = floorsOf(snapshot);
  const states = useMemo(() => Object.fromEntries(list.map((f) => [f.id, agentState(snapshot, f.id, working, blocked)])), [list, snapshot, working, blocked]);
  // What each agent is doing, from real data only (PRD T4): the running
  // request, the draft that waits, the honest failure reason, the last filed work.
  const activities = useMemo(
    () =>
      Object.fromEntries(
        list.map((f) => {
          const state = states[f.id];
          const open = waiting(snapshot, f.id);
          const filed = approvalsFor(snapshot, f.id)
            .filter((a) => a.status === "approved")
            .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0))[0];
          const text =
            state === "working"
              ? t("Working on: {task}", { task: workingOn ?? t("your request") })
              : state === "waiting"
                ? open.length > 1
                  ? t("Needs your OK: {title} (+{n} more)", { title: open[0].title, n: open.length - 1 })
                  : t("Needs your OK: {title}", { title: open[0]?.title ?? "" })
                : state === "blocked"
                  ? t("Stuck: {reason}", { reason: blocked[f.id] ?? "" })
                  : state === "done"
                    ? t("Filed: {title}", { title: filed?.title ?? "" })
                    : state === "paused"
                      ? t("Paused by you. Away from the desk.")
                      : t("On a coffee break. Free for a job.");
          return [f.id, { who: t(f.lead), status: t(STATE_LABEL[state]), text }];
        }),
      ),
    [list, states, snapshot, workingOn, blocked],
  );

  // T1: Esc steps out.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc steps out of the office, then out to the whole tower.
      if (inside) stepOut();
      else if (floor && !(e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [role=dialog]"))) selectFloor(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inside, floor, stepOut, selectFloor]);

  const current = list.find((f) => f.id === floor) ?? null;
  const company = companyOf(snapshot);
  const [decor, setDecor] = useDecor(company);
  const [panel, setPanel] = useState<"decor" | "city" | "lobby" | null>(null);
  const [lapse, setLapse] = useState<Timelapse | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const pick = useRef<((x: number, y: number) => DepartmentId | null) | null>(null);
  const [dropping, setDropping] = useState(false);
  const frame = lapse ? lapse.frames[lapse.index] : null;
  const onDrop = (e: React.DragEvent, target?: DepartmentId | null) => {
    e.preventDefault();
    setDropping(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const id = target ?? pick.current?.(e.clientX, e.clientY) ?? floor;
    const dept = list.find((f) => f.id === id && f.id !== "board");
    if (!dept) return toast(t("Drop the file on a floor to give that department the work."), "info");
    selectFloor(dept.id);
    void giveFile(file, dept);
  };

  // A new floor rises once; afterwards it simply stands.
  useEffect(() => {
    if (!risen) return;
    const t = setTimeout(() => useStore.setState({ risen: null }), 1600);
    return () => clearTimeout(t);
  }, [risen]);

  return (
    <div className="tower">
      <div
        className={`tower-stage ${dropping ? "is-dropping" : ""}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes("Files")) return;
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(e) => e.currentTarget === e.target && setDropping(false)}
        onDrop={(e) => onDrop(e)}
      >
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
              milestones={frame ? frame.flags : snapshot ? milestones(snapshot).length - 1 : 0}
              activities={activities}
              pack={packOf(snapshot)}
              decor={decor}
              signText={lapse && !lapse.showName ? null : company}
              only={frame ? frame.floors : null}
              hideBubbles={!!lapse}
              capture
              onCanvas={setCanvas}
              pickRef={pick}
              onSelect={(id) => selectFloor(id)}
              onStepIn={(id) => selectFloor(id, true)}
              onClear={() => selectFloor(null)}
            />
            {!inside && !lapse && snapshot && <TowerTools onDecor={() => setPanel("decor")} onLapse={() => setLapse(startTimelapse(snapshot, reducedMotion))} onCity={() => setPanel("city")} onLobby={() => setPanel("lobby")} />}
            {lapse && <TimelapseBar lapse={lapse} setLapse={setLapse} canvas={canvas} />}
            {dropping && <div className="tower-drop" aria-hidden>{t("Drop it on a floor to give that department the work")}</div>}
            {floor && !inside && !lapse && (
              <button className="btn btn-small tower-whole" onClick={() => selectFloor(null)}>
                <Icon name="tower" /> {t("Whole tower")}
              </button>
            )}
            <p className="tower-hint muted small" aria-hidden>
              {floor ? t("Click again to step in · Esc for the whole tower") : t("Drag to turn · scroll to ride · click a floor to zoom")}
            </p>
          </Suspense>
        )}
        {justOpened && !simpleView && <MovingIn floors={list} reducedMotion={reducedMotion} />}
        {risen && !justOpened && <NewFloorCaption id={risen} />}
        <HandoffFolder reducedMotion={reducedMotion} />
        {!justOpened && <Tour floors={list} />}
        {inside && current && <Office dept={current} state={states[current.id]} onClose={stepOut} />}
      </div>
      <FloorRail floors={list} states={states} selected={floor} onDropFile={onDrop} />
      {panel === "decor" && <DecorPanel decor={decor} onChange={setDecor} onClose={() => setPanel(null)} />}
      {panel === "city" && <CityPanel onClose={() => setPanel(null)} />}
      {panel === "lobby" && <LobbyPanel onClose={() => setPanel(null)} />}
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
function FloorRail({ floors, states, selected, onDropFile }: { floors: Department[]; states: Record<string, AgentState>; selected: DepartmentId | null; onDropFile(e: React.DragEvent, id: DepartmentId): void }) {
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
                onDragOver={(e) => e.dataTransfer.types.includes("Files") && f.id !== "board" && e.preventDefault()}
                onDrop={(e) => {
                  e.stopPropagation();
                  onDropFile(e, f.id);
                }}
                aria-label={`${t("Floor {n}", { n: floors.length - i })}, ${t(f.name)}, ${t(STATE_LABEL[states[f.id]])}${n ? `, ${t("{n} waiting", { n })}` : ""}`}
              >
                <span className="rail-n">{floors.length - i}</span>
                <span className="rail-name">{t(spec(f.id).short)}</span>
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
      {n ? tn(n, "{floor} is moving in with {n} skill.", "{floor} is moving in with {n} skills.", { floor: t(spec(id).name) }) : t("{floor} is moving in.", { floor: t(spec(id).name) })}
    </div>
  );
}

/** PRD D1 and 10.2: open a standard floor, or describe a custom one in one sentence. */
function AddFloor() {
  const { snapshot, addFloor } = useStore();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  if (!snapshot) return null;
  const have = new Set(snapshot.state.departments.map((d) => d.id));
  const missing = FLOOR_ORDER.filter((id) => !have.has(id));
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
                title={t(spec(id).mission)}
                onClick={() => {
                  setOpen(false);
                  void addFloor(buildDepartment(id, snapshot.state.profile));
                }}
              >
                + {t(spec(id).short)}
              </button>
            </li>
          ))}
          <li>
            <button
              role="menuitem"
              onClick={() => {
                setOpen(false);
                setCustom(true);
              }}
            >
              {t("+ Describe your own…")}
            </button>
          </li>
        </ul>
      )}
      {custom && <CustomFloor onClose={() => setCustom(false)} />}
    </div>
  );
}

/** PRD 10.2: one sentence in, a proposed role the owner edits and confirms. */
function CustomFloor({ onClose }: { onClose(): void }) {
  const { snapshot, addFloor, ai } = useStore();
  const [sentence, setSentence] = useState("");
  const [draft, setDraft] = useState<FloorSpec | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!snapshot) return null;
  const ready = !!(ai?.provider && ai.model && ai.keys[ai.provider]) && !ai.stopped;

  const propose = async () => {
    setBusy(true);
    setNote(null);
    let made = proposeFloor(sentence);
    if (ready) {
      try {
        const reply = await backend.aiChat({ provider: ai!.provider!, model: ai!.model!, system: FLOOR_PROMPT, messages: [{ role: "user", content: sentence.trim() }] });
        made = parseFloor(reply.text) ?? made;
      } catch (e) {
        setNote(t("The AI could not answer ({why}). Here is a starting point made without it.", { why: e instanceof Error ? e.message : String(e) }));
      }
    }
    setDraft(made);
    setBusy(false);
  };
  const edit = (patch: Partial<FloorSpec>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  return (
    <Modal
      title={t("A floor of your own")}
      onClose={onClose}
      foot={
        draft ? (
          <>
            <button className="btn btn-ghost" onClick={() => setDraft(null)}>
              {t("Back")}
            </button>
            <button
              className="btn btn-primary"
              disabled={!draft.name.trim()}
              onClick={() => {
                onClose();
                void addFloor(buildCustom({ ...draft, short: draft.name }, snapshot.state.profile, snapshot.state.departments.map((d) => d.id)));
              }}
            >
              {t("Open this floor")}
            </button>
          </>
        ) : (
          <button className="btn btn-primary" disabled={!sentence.trim() || busy} onClick={() => void propose()}>
            {busy ? t("Thinking…") : t("Propose a role")}
          </button>
        )
      }
    >
      {!draft ? (
        <Field label={t("In one sentence, who do you need?")} hint={t("For example: I need someone to manage our 12 rental flats.")}>
          <textarea rows={2} value={sentence} onChange={(e) => setSentence(e.target.value)} autoFocus />
        </Field>
      ) : (
        <FormGrid>
          {note && (
            <div className="span2">
              <Alert tone="warning">{note}</Alert>
            </div>
          )}
          <Field label={t("Floor name")}>
            <input value={draft.name} maxLength={40} onChange={(e) => edit({ name: e.target.value })} />
          </Field>
          <Field label={t("Lead")}>
            <input value={draft.lead} maxLength={40} onChange={(e) => edit({ lead: e.target.value })} />
          </Field>
          <Field label={t("Mission")} wide>
            <textarea rows={2} value={draft.mission} onChange={(e) => edit({ mission: e.target.value })} />
          </Field>
          <Field label={t("Tasks, one per line")} wide>
            <textarea rows={4} value={draft.results.join("\n")} onChange={(e) => edit({ results: e.target.value.split("\n") })} />
          </Field>
          <Field label={t("Always asks you before")} wide hint={t("Money, publishing, sending to someone new and the rest of the safety list are always added.")}>
            <input value={draft.needsApproval} onChange={(e) => edit({ needsApproval: e.target.value })} />
          </Field>
          <p className="muted small span2">{t("It starts at trust level 1: it prepares drafts and you decide.")}</p>
        </FormGrid>
      )}
    </Modal>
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
  const { snapshot, openAsk, apply, stopAi, blocked, setBlocked } = useStore();
  const role = spec(dept.id);
  const items = approvalsFor(snapshot, dept.id);
  const open = items.filter((a) => a.status === "waiting");
  const done = items.filter((a) => a.status === "approved");
  const log = (snapshot?.events ?? []).filter((e) => e.departmentId === dept.id).slice(-5).reverse();
  const sources = (snapshot?.events ?? []).filter((e) => e.departmentId === dept.id && e.kind === "ai_call").slice(-1);
  const [correcting, setCorrecting] = useState(false);
  const [correction, setCorrection] = useState("");
  const isBoard = dept.id === "board";
  const fixed = isBoard || dept.id === "ceo";

  const correct = async () => {
    const line = correction.trim();
    if (!line) return;
    if (await apply(() => backend.setMemory(dept.id, [...(snapshot?.memory?.[dept.id] ?? []), line]))) {
      setCorrection("");
      setCorrecting(false);
      toast(t("{floor} will remember that.", { floor: t(dept.name) }), "success");
    }
  };

  return (
    <aside className="drawer office" aria-label={t("{floor} office", { floor: t(dept.name) })}>
      <header className="office-head">
        <div>
          <h2 className="title">{t(dept.name)}</h2>
          <p className="muted">
            {t(dept.lead)} · <Pill tone={STATE_TONE[state]}>{t(STATE_LABEL[state])}</Pill>
            {!isBoard && (
              <>
                {" "}
                · <span title={t(TRUST_HELP[dept.trust ?? 1])}>{t("Level {n}, {name}", { n: dept.trust ?? 1, name: t(TRUST_NAMES[dept.trust ?? 1]) })}</span>
              </>
            )}
          </p>
        </div>
        <button className="btn btn-ghost btn-small" onClick={onClose}>
          {t("Step out")}{" "}<kbd>Esc</kbd>
        </button>
      </header>
      <div className="office-body">
        <p>{t(role.mission)}</p>

        {blocked[dept.id] && (
          <Alert
            tone="error"
            title={t("Blocked")}
            action={
              <button className="btn btn-small" onClick={() => setBlocked(dept.id, null)}>
                {t("Clear")}
              </button>
            }
          >
            {blocked[dept.id]}
          </Alert>
        )}
        {state === "working" && (
          <Alert tone="info" title={t("Working on your request now")}>
            {t("It reads the Company Brief, its charter and memory, and only the skill that fits.")}
          </Alert>
        )}

        {!isBoard && (
          <div className="office-actions">
            <button className="btn btn-primary" disabled={dept.paused} onClick={() => openAsk({ text: "", departmentId: dept.id })}>
              {t("Give the {lead} a job", { lead: t(dept.lead) })}
            </button>
            {state === "working" ? (
              <button className="btn btn-danger" onClick={() => void stopAi()}>
                <Icon name="stop" /> {t("Stop")}
              </button>
            ) : (
              !fixed && (
                <button className="btn" onClick={() => void apply(() => backend.updateFloor(dept.id, { paused: !dept.paused }))}>
                  {dept.paused ? t("Resume") : t("Pause")}
                </button>
              )
            )}
            <button className="btn" aria-expanded={correcting} onClick={() => setCorrecting((c) => !c)}>
              {t("Correct")}
            </button>
          </div>
        )}
        {dept.paused && <p className="muted small">{t("Paused: it takes no new work until you resume it. Its drafts stay on the desk.")}</p>}
        {correcting && (
          <div className="office-correct">
            <Field label={t("What should it do differently?")} hint={t("Saved to its memory and sent with every request.")}>
              <textarea rows={2} value={correction} autoFocus onChange={(e) => setCorrection(e.target.value)} placeholder={t("Prices are always in euros, with VAT.")} />
            </Field>
            <button className="btn btn-primary btn-small" disabled={!correction.trim()} onClick={() => void correct()}>
              {t("Remember this")}
            </button>
          </div>
        )}

        {isBoard && snapshot && (
          <section>
            <h3 className="section-h">{t("Milestones")}</h3>
            <ul className="plain small">
              {milestones(snapshot).map((m) => (
                <li key={m.id}>
                  ✓ {t(m.label)} <span className="muted">· {new Date(m.at).toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" })}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {isBoard ? (
          <p className="muted">{t("This is your floor. Decisions you make on the Approvals desk are recorded here and in board/decisions.md.")}</p>
        ) : (
          <p className="muted small">{t("Always asks you before: {what}", { what: t(role.needsApproval).toLowerCase() })}</p>
        )}
        {sources.length > 0 && (
          <p className="muted small">
            {t("Last source: {what}", { what: sources[0].summary })}
          </p>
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
                <li key={a.id}>
                  ✓ {a.title}
                  {a.auto && <span className="muted small"> · {t("filed by its allowance")}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {open.length === 0 && done.length === 0 && !isBoard && <p className="muted">{t("Nothing on this desk yet.")}</p>}

        {!isBoard && skillsFor(snapshot, dept.id).length > 0 && (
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

        {!isBoard && <MemoryList dept={dept} />}
        {!isBoard && <FloorSettings dept={dept} />}

        <section>
          <h3 className="section-h">{t("Log")}</h3>
          <ul className="plain small muted">
            {log.map((e) => (
              <li key={e.id}>
                {new Date(e.at).toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" })} · {e.summary}
                {e.by && <span> · {t("by {name}", { name: e.by })}</span>}
              </li>
            ))}
          </ul>
        </section>
        {!fixed && (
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

/** PRD 10.3: the owner can read, correct and delete every line the floor remembers. */
function MemoryList({ dept }: { dept: Department }) {
  const { snapshot, apply } = useStore();
  const lines = snapshot?.memory?.[dept.id] ?? [];
  const [editing, setEditing] = useState<number | null>(null);
  const [text, setText] = useState("");
  const save = (next: string[]) => apply(() => backend.setMemory(dept.id, next));
  return (
    <section>
      <h3 className="section-h">{t("Memory")}</h3>
      <p className="muted small">
        <code>departments/{dept.id}/memory.md</code>
      </p>
      {lines.length === 0 ? (
        <p className="muted small">{t("Nothing yet. It learns when you correct it or edit a draft before approving.")}</p>
      ) : (
        <ul className="plain small memory-list">
          {lines.map((l, i) => (
            <li key={i}>
              {editing === i ? (
                <span className="memory-edit">
                  <input value={text} autoFocus onChange={(e) => setText(e.target.value)} aria-label={t("Memory line")} />
                  <button
                    className="btn btn-small btn-primary"
                    onClick={async () => {
                      if (await save(lines.map((x, j) => (j === i ? text : x)))) setEditing(null);
                    }}
                  >
                    {t("Save")}
                  </button>
                  <button className="btn btn-small btn-ghost" onClick={() => setEditing(null)}>
                    {t("Cancel")}
                  </button>
                </span>
              ) : (
                <>
                  <span>{l}</span>
                  <span className="memory-tools">
                    <button
                      className="btn-icon"
                      title={t("Edit")}
                      aria-label={t("Edit")}
                      onClick={() => {
                        setEditing(i);
                        setText(l);
                      }}
                    >
                      <Icon name="edit" size={14} />
                    </button>
                    <button className="btn-icon" title={t("Delete")} aria-label={t("Delete")} onClick={() => void save(lines.filter((_, j) => j !== i))}>
                      <Icon name="delete" size={14} />
                    </button>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** PRD K2: a floor's own 30-day budget, checked by the core before every call. */
function FloorBudget({ dept }: { dept: Department }) {
  const { apply } = useStore();
  const [used, setUsed] = useState<number | null>(null);
  const [value, setValue] = useState(dept.budget ? String(dept.budget) : "");
  useEffect(() => setValue(dept.budget ? String(dept.budget) : ""), [dept.budget]);
  useEffect(() => {
    backend.usage().then((u) => setUsed(u.byDepartment.find((b) => b.key === dept.id)?.used ?? 0), () => setUsed(null));
  }, [dept.id, dept.budget]);
  const n = Number(value.replace(/[\s,.]/g, ""));
  const valid = value.trim() === "" || (Number.isInteger(n) && n > 0);
  const next = value.trim() === "" ? null : n;
  return (
    <Field
      label={t("Token budget for this floor")}
      hint={
        used == null
          ? t("Tokens per 30 days, on top of the company's budget. Empty means no limit of its own.")
          : dept.budget
            ? t("{used} of {budget} tokens used in the last 30 days.", { used: used.toLocaleString(locale()), budget: dept.budget.toLocaleString(locale()) })
            : t("{used} tokens used in the last 30 days. Empty means no limit of its own.", { used: used.toLocaleString(locale()) })
      }
    >
      <span className="memory-edit">
        <input inputMode="numeric" value={value} placeholder={t("No limit")} onChange={(e) => setValue(e.target.value)} aria-invalid={!valid} />
        <button className="btn btn-small" disabled={!valid || next === (dept.budget ?? null)} onClick={() => void apply(() => backend.updateFloor(dept.id, { budget: next }))}>
          {t("Save")}
        </button>
      </span>
    </Field>
  );
}

/** PRD D1 and 14.1: rename, reorder, trust level and the kinds it may file alone. */
function FloorSettings({ dept }: { dept: Department }) {
  const { snapshot, apply } = useStore();
  const [name, setName] = useState(dept.name);
  useEffect(() => setName(dept.name), [dept.name]);
  const trust = dept.trust ?? 1;
  const list = floorsOf(snapshot).filter((f) => f.id !== "board" && f.id !== "ceo");
  const i = list.findIndex((f) => f.id === dept.id);
  const move = (by: number) => {
    const ids = list.map((f) => f.id);
    const [x] = ids.splice(i, 1);
    ids.splice(i + by, 0, x);
    void apply(() => backend.reorderFloors(ids));
  };
  return (
    <details className="office-settings">
      <summary className="section-h">{t("Floor settings")}</summary>
      <Field label={t("Name")}>
        <span className="memory-edit">
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <button className="btn btn-small" disabled={!name.trim() || name === dept.name} onClick={() => void apply(() => backend.updateFloor(dept.id, { name }))}>
            {t("Rename")}
          </button>
        </span>
      </Field>
      <fieldset className="trust">
        <legend className="field-label">{t("Trust level")}</legend>
        {([1, 2, 3] as TrustLevel[]).map((n) => (
          <label key={n} className="trust-option">
            <input type="radio" name={`trust-${dept.id}`} checked={trust === n} onChange={() => void apply(() => backend.updateFloor(dept.id, { trust: n }))} />
            <span>
              <strong>
                {n}. {t(TRUST_NAMES[n])}
              </strong>
              <span className="muted small"> {t(TRUST_HELP[n])}</span>
            </span>
          </label>
        ))}
        <p className="muted small">{t("Money, publishing, sending to someone new, signing, deleting and sharing personal data always wait for you.")}</p>
      </fieldset>
      <FloorAiChoice dept={dept} />
      <FloorBudget dept={dept} />
      {(dept.allow ?? []).length > 0 && (
        <div>
          <span className="field-label">{t("Filed without asking")}</span>
          <ul className="plain small">
            {(dept.allow ?? []).map((k) => (
              <li key={k}>
                {kindLabel(k)}{" "}
                <button className="link" onClick={() => void apply(() => backend.allowKind(dept.id, k, false))}>
                  {t("Ask me again")}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {i >= 0 && (
        <div className="office-actions">
          <button className="btn btn-small" disabled={i === 0} onClick={() => move(-1)}>
            {t("Move up")}
          </button>
          <button className="btn btn-small" disabled={i === list.length - 1} onClick={() => move(1)}>
            {t("Move down")}
          </button>
        </div>
      )}
    </details>
  );
}

/** PRD A6: each floor can use the company's AI, its own provider, or none at all. */
function FloorAiChoice({ dept }: { dept: Department }) {
  const { ai, apply } = useStore();
  const own = dept.ai;
  const value = !own ? "company" : "mode" in own ? "none" : own.provider;
  const [model, setModel] = useState(own && "model" in own ? own.model : "");
  const withKeys = PROVIDERS.filter((p) => ai?.keys[p.id]);
  const save = (next: FloorAi | null) => void apply(() => backend.updateFloor(dept.id, { ai: next }));
  return (
    <Field label={t("AI for this floor")} hint={value === "none" ? t("Its work never leaves this computer: it makes templates you fill in.") : t("The free-only rule still applies.")}>
      <span className="memory-edit">
        <select
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "company") save(null);
            else if (v === "none") save({ mode: "none" });
            else if (model.trim()) save({ provider: v, model: model.trim() });
            else save({ provider: v, model: ai?.model ?? "" });
          }}
        >
          <option value="company">{t("Same as the company")}</option>
          <option value="none">{t("No AI: keep it on this computer")}</option>
          {withKeys.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {own && "provider" in own && (
          <>
            <input value={model} placeholder={t("Model")} aria-label={t("Model")} onChange={(e) => setModel(e.target.value)} />
            <button className="btn btn-small" disabled={!model.trim() || model === own.model} onClick={() => save({ provider: own.provider, model: model.trim() })}>
              {t("Save")}
            </button>
          </>
        )}
      </span>
    </Field>
  );
}

/** PRD T5: a folder travels between floors when one hands real work to the next. */
function HandoffFolder({ reducedMotion }: { reducedMotion: boolean }) {
  const handoff = useStore((s) => s.handoff);
  const [shown, setShown] = useState<typeof handoff>(null);
  useEffect(() => {
    if (!handoff) return;
    setShown(handoff);
    const id = setTimeout(() => setShown(null), reducedMotion ? 2500 : 2200);
    return () => clearTimeout(id);
  }, [handoff, reducedMotion]);
  if (!shown) return null;
  return (
    <div className={`handoff ${reducedMotion ? "still" : ""}`} role="status">
      <span className="handoff-folder" aria-hidden>
        <Icon name="files" />
      </span>
      {t("{from} handed the work to {to}", { from: t(spec(shown.from).name), to: t(spec(shown.to).name) })}
    </div>
  );
}

/**
 * PRD N10: a 60-second guided visit of the user's own building. Each step
 * points at something real: their floors, their waiting drafts, their CEO.
 */
function Tour({ floors }: { floors: Department[] }) {
  const { snapshot, tour, selectFloor, stepOut } = useStore();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>(".btn-primary")?.focus();
  }, [tour]);
  if (tour == null || !snapshot) return null;
  const name = snapshot.state.profile.name || t("your company");
  const work = floors.filter((f) => f.id !== "board" && f.id !== "ceo");
  const busy = floors.find((f) => waiting(snapshot, f.id).length > 0);
  const steps: { text: string; go?(): void }[] = [
    { text: t("This is {name}. Each floor is a department with one agent: {n} floors, built from your answers.", { name, n: floors.length }) },
    { text: t("The rail on the right lists every floor. A number means drafts wait for you there."), go: () => selectFloor(null) },
    busy
      ? { text: t("{floor} glows sunrise: {n} drafts wait for you. Nothing leaves without your approval.", { floor: t(busy.name), n: waiting(snapshot, busy.id).length }), go: () => selectFloor(busy.id) }
      : { text: t("A floor glows sunrise when something waits for you. Nothing leaves without your approval.") },
    { text: t("Step into a floor to see its office: its job, its memory, its log, and Pause, Correct or Stop."), go: () => selectFloor((busy ?? work[0] ?? floors[0]).id, true) },
    { text: t("The roof is the Board: you. Your decisions are written to board/decisions.md."), go: () => (stepOut(), selectFloor("board")) },
    { text: t("Give any floor a job with Ctrl K. That's the tour: the building only moves when real work happens.") },
  ];
  const i = Math.min(tour, steps.length - 1);
  const end = () => {
    stepOut();
    useStore.setState({ tour: null });
  };
  const next = () => {
    if (i >= steps.length - 1) return end();
    steps[i + 1].go?.();
    useStore.setState({ tour: i + 1 });
  };
  return (
    <div ref={box} className="tour card" role="dialog" aria-label={t("Tower tour")} aria-live="polite">
      <p className="muted small">{t("Tour · {n} of {all}", { n: i + 1, all: steps.length })}</p>
      <p>{steps[i].text}</p>
      <div className="office-actions">
        <button className="btn btn-primary btn-small" onClick={next}>
          {i >= steps.length - 1 ? t("Done") : t("Next")}
        </button>
        {i < steps.length - 1 && (
          <button className="btn btn-ghost btn-small" onClick={end}>
            {t("Skip the tour")}
          </button>
        )}
      </div>
    </div>
  );
}
