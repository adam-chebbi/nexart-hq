import { useState } from "react";
import { COLUMNS } from "./labels";
import { backend } from "../backend";
import { spec } from "../domain/departments";
import { isoToday } from "../domain/finance";
import { shiftDay, weekOf } from "../domain/social";
import type { DepartmentId, Task, TaskStatus } from "../domain/types";
import { floors, useStore } from "../store";
import { EmptyState, Field, FormGrid, Icon, Modal, PageHead, Pill, Tabs, confirmAction } from "../design/kit";
import { fmtDate, t } from "../i18n";

type View = "list" | "board" | "calendar";

const blank = (): Task => ({ id: "", title: "", notes: "", departmentId: null, status: "todo", due: null, createdAt: 0, doneAt: null });

/** PRD 9.2 Work: tasks as a list, board or calendar. Main action: New task. */
export function WorkScreen() {
  const { snapshot, apply, openAsk } = useStore();
  const [view, setView] = useState<View>("list");
  const [editing, setEditing] = useState<Task | null>(null);
  const [day, setDay] = useState(isoToday());
  if (!snapshot) return null;
  const tasks = [...(snapshot.state.tasks ?? [])].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.createdAt - b.createdAt);
  const move = (task: Task, status: TaskStatus) => void apply(() => backend.taskSave({ ...task, status }));
  const today = isoToday();

  const Card = ({ task }: { task: Task }) => (
    <li
      className={`card task ${task.status}`}
      draggable
      onDragStart={(e) => e.dataTransfer.setData("text/task", task.id)}
    >
      <button className="task-title link" onClick={() => setEditing(task)}>
        {task.status === "done" ? <s>{task.title}</s> : task.title}
      </button>
      <span className="task-meta small muted">
        {task.departmentId ? t(spec(task.departmentId).name) : t("You")}
        {task.due && (
          <>
            {" · "}
            {task.due < today && task.status !== "done" ? <Pill tone="accent">{t("Late: {day}", { day: fmtDate(new Date(`${task.due}T12:00:00`).getTime(), { day: "numeric", month: "short" }) })}</Pill> : fmtDate(new Date(`${task.due}T12:00:00`).getTime(), { day: "numeric", month: "short" })}
          </>
        )}
      </span>
      <span className="task-actions">
        {task.status !== "done" && (
          <button className="btn btn-small btn-ghost" onClick={() => move(task, task.status === "todo" ? "doing" : "done")}>
            {task.status === "todo" ? t("Start") : t("Done")}
          </button>
        )}
        {task.departmentId && task.departmentId !== "board" && task.status !== "done" && (
          <button className="btn btn-small btn-ghost" onClick={() => openAsk({ text: task.title + (task.notes ? `\n\n${task.notes}` : ""), departmentId: task.departmentId })}>
            {t("Ask the floor")}
          </button>
        )}
      </span>
    </li>
  );

  const week = weekOf(day);
  return (
    <div className="page page-wide work">
      <PageHead
        title={t("Work")}
        lead={t("Your tasks and your floors' tasks. A task given to a floor becomes a request when you ask it.")}
        actions={
          <button className="btn btn-primary" onClick={() => setEditing(blank())}>
            {t("New task")}
          </button>
        }
      />
      <Tabs<View>
        label={t("View")}
        value={view}
        onChange={setView}
        items={[
          { id: "list", label: t("List") },
          { id: "board", label: t("Board") },
          { id: "calendar", label: t("Calendar") },
        ]}
      />
      {!tasks.length ? (
        <EmptyState
          icon={<Icon name="work" size={24} />}
          title={t("No tasks yet.")}
          body={t("Write down the next thing to do, for you or for a floor.")}
          action={
            <button className="btn btn-small" onClick={() => setEditing(blank())}>
              {t("New task")}
            </button>
          }
        />
      ) : view === "list" ? (
        <ul className="plain task-list">{tasks.map((x) => <Card key={x.id} task={x} />)}</ul>
      ) : view === "board" ? (
        <div className="task-board">
          {COLUMNS.map((c) => (
            <section
              key={c.id}
              className="task-col"
              aria-label={t(c.label)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const task = tasks.find((x) => x.id === e.dataTransfer.getData("text/task"));
                if (task && task.status !== c.id) move(task, c.id);
              }}
            >
              <h2 className="section-h">
                {t(c.label)} <span className="muted">{tasks.filter((x) => x.status === c.id).length}</span>
              </h2>
              <ul className="plain task-list">{tasks.filter((x) => x.status === c.id).map((x) => <Card key={x.id} task={x} />)}</ul>
            </section>
          ))}
        </div>
      ) : (
        <>
          <div className="week-bar">
            <button className="btn btn-small" onClick={() => setDay(shiftDay(day, -7))} aria-label={t("Previous week")}>
              ←
            </button>
            <strong>
              {fmtDate(new Date(`${week[0]}T12:00:00`).getTime(), { day: "numeric", month: "short" })} – {fmtDate(new Date(`${week[6]}T12:00:00`).getTime(), { day: "numeric", month: "short", year: "numeric" })}
            </strong>
            <button className="btn btn-small" onClick={() => setDay(shiftDay(day, 7))} aria-label={t("Next week")}>
              →
            </button>
          </div>
          <div className="task-week">
            {week.map((d) => (
              <section
                key={d}
                className={`task-day ${d === today ? "today" : ""}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const task = tasks.find((x) => x.id === e.dataTransfer.getData("text/task"));
                  if (task && task.due !== d) void apply(() => backend.taskSave({ ...task, due: d }));
                }}
              >
                <h3 className="small">{fmtDate(new Date(`${d}T12:00:00`).getTime(), { weekday: "short", day: "numeric" })}</h3>
                <ul className="plain task-list">{tasks.filter((x) => x.due === d).map((x) => <Card key={x.id} task={x} />)}</ul>
              </section>
            ))}
          </div>
          <p className="muted small">{t("Drag a task to another day to move it. Tasks without a day are in the list.")}</p>
        </>
      )}
      {editing && <TaskEditor task={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function TaskEditor({ task, onClose }: { task: Task; onClose(): void }) {
  const { snapshot, apply } = useStore();
  const [x, setX] = useState(task);
  const set = (p: Partial<Task>) => setX({ ...x, ...p });
  const list = floors(snapshot);
  return (
    <Modal
      title={task.id ? t("Task") : t("New task")}
      onClose={onClose}
      foot={
        <>
          {task.id && (
            <button
              className="btn btn-ghost"
              onClick={async () => {
                if (await confirmAction({ title: t("Delete this task?"), confirm: t("Delete"), tone: "danger" })) {
                  onClose();
                  void apply(() => backend.taskDelete(task.id));
                }
              }}
            >
              {t("Delete")}
            </button>
          )}
          <button
            className="btn btn-primary"
            disabled={!x.title.trim()}
            onClick={async () => {
              if (await apply(() => backend.taskSave(x))) onClose();
            }}
          >
            {t("Save")}
          </button>
        </>
      }
    >
      <FormGrid>
        <Field label={t("Task")} wide>
          <input autoFocus value={x.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label={t("Who")}>
          <select value={x.departmentId ?? ""} onChange={(e) => set({ departmentId: (e.target.value || null) as DepartmentId | null })}>
            <option value="">{t("You")}</option>
            {list
              .filter((f) => f.id !== "board")
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {t(f.name)}
                </option>
              ))}
          </select>
        </Field>
        <Field label={t("Due")}>
          <input type="date" value={x.due ?? ""} onChange={(e) => set({ due: e.target.value || null })} />
        </Field>
        <Field label={t("Status")}>
          <select value={x.status} onChange={(e) => set({ status: e.target.value as TaskStatus })}>
            {COLUMNS.map((c) => (
              <option key={c.id} value={c.id}>
                {t(c.label)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Notes")} wide>
          <textarea rows={3} value={x.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </FormGrid>
    </Modal>
  );
}
