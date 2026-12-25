import { useEffect, useRef, useState } from "react";
import { alwaysAsks, spec } from "../domain/departments";
import { kindLabel } from "../domain/floors";
import { backend } from "../backend";
import type { Approval, DepartmentId } from "../domain/types";
import { copyText, EmptyState, Icon, Progress, Tabs, useContextMenu } from "../design/kit";
import { useStore, waiting } from "../store";
import { Markdown } from "../ui/Markdown";
import { t, locale } from "../i18n";

export function ApprovalsScreen() {
  const { snapshot, decide, go } = useStore();
  const all = waiting(snapshot);
  const [floor, setFloor] = useState<DepartmentId | "all">("all");
  const [review, setReview] = useState(false);
  const list = floor === "all" ? all : all.filter((a) => a.departmentId === floor);
  const floorsWaiting = [...new Set(all.map((a) => a.departmentId))];
  const decided = (snapshot?.state.approvals ?? []).filter((a) => a.status !== "waiting").sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0));
  const [active, setActive] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);

  const current = list[Math.min(active, list.length - 1)];

  // PRD 7.2: clear the desk from the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [role=dialog]")) return;
      if (!current) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown" || e.key === "ArrowRight") setActive((a) => Math.min(list.length - 1, a + 1));
      else if (k === "k" || e.key === "ArrowUp" || e.key === "ArrowLeft") setActive((a) => Math.max(0, a - 1));
      else if (e.key === "Escape" && review) setReview(false);
      else if (k === "a") void decide(current.id, true);
      else if (k === "r") void decide(current.id, false);
      else if (k === "e") setEditing(current.id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, list.length, decide, editing, review]);

  const position = current ? list.indexOf(current) + 1 : 0;

  if (review && current) {
    return (
      <div key="review" className="page review-mode">
        <header className="review-head">
          <button className="btn btn-ghost btn-small" onClick={() => setReview(false)}>
            {t("Leave review")} <kbd>Esc</kbd>
          </button>
          <Progress value={position} max={list.length} label={t("{i} of {n}", { i: position, n: list.length })} />
          <span className="small muted">{t("{i} of {n}", { i: position, n: list.length })}</span>
        </header>
        <p className="muted small keys">
          <kbd>A</kbd> {t("approve ·")}{" "}<kbd>E</kbd> {t("edit ·")}{" "}<kbd>R</kbd> {t("reject ·")}{" "}<kbd>←</kbd>/<kbd>→</kbd> {t("move")}
        </p>
        <ApprovalCard key={current.id} approval={current} active scroll={false} editing={editing === current.id} onEdit={(on) => setEditing(on ? current.id : null)} />
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Approvals")}</h1>
          <p className="muted">{t("Agents prepare; you decide. Nothing on this desk has left your computer.")}</p>
        </div>
        {list.length > 0 && (
          <div className="page-actions">
            <p className="muted small keys">
              <kbd>A</kbd> {t("approve ·")}{" "}<kbd>E</kbd> {t("edit ·")}{" "}<kbd>R</kbd> {t("reject ·")}{" "}<kbd>J</kbd>/<kbd>K</kbd> {t("move")}
            </p>
            <button className="btn btn-primary btn-small" onClick={() => setReview(true)}>
              {t("Review one by one")}
            </button>
          </div>
        )}
      </header>

      {floorsWaiting.length > 1 && (
        <Tabs
          className="approvals-floors"
          label={t("Floors")}
          value={floor}
          onChange={(f) => {
            setFloor(f);
            setActive(0);
          }}
          items={[{ id: "all" as const, label: t("All"), count: all.length }, ...floorsWaiting.map((d) => ({ id: d, label: t(spec(d).name), count: all.filter((a) => a.departmentId === d).length }))]}
        />
      )}

      {list.length === 0 ? (
        <EmptyState
          icon={<Icon name="check" size={28} />}
          title={t("The desk is clear.")}
          body={t("New drafts appear here when a floor prepares something for you.")}
          action={
            <button className="btn btn-primary btn-small" onClick={() => go("today")}>
              {t("Back to Today")}
            </button>
          }
        />
      ) : (
        <div className="stack">
          {list.map((a, i) => (
            <ApprovalCard key={a.id} approval={a} active={a.id === current?.id} editing={editing === a.id} onEdit={(on) => setEditing(on ? a.id : null)} onFocus={() => setActive(i)} />
          ))}
        </div>
      )}

      {decided.length > 0 && (
        <section className="history">
          <h2 className="section-h">{t("Decided")}</h2>
          <ul className="plain">
            {decided.map((a) => (
              <li key={a.id}>
                <span className={a.status === "approved" ? "ok" : "muted"}>{a.status === "approved" ? `✓ ${t("Approved")}` : `✕ ${t("Rejected")}`}</span> · {a.title}
                <span className="muted"> · {t(spec(a.departmentId).name)}</span>
                {a.decidedBy && <span className="muted small"> · {t("by {name}", { name: a.decidedBy })}</span>}
                {a.file && <span className="muted small"> · {t("saved as {file}", { file: a.file })}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

interface CardProps {
  approval: Approval;
  compact?: boolean;
  active?: boolean;
  editing?: boolean;
  onEdit?(on: boolean): void;
  onFocus?(): void;
  /** Scroll the active card into view (lists only). */
  scroll?: boolean;
}

export function ApprovalCard({ approval: a, compact, active, editing: editingProp, onEdit, onFocus, scroll = true }: CardProps) {
  const decide = useStore((s) => s.decide);
  const apply = useStore((s) => s.apply);
  const floor = useStore((s) => s.snapshot?.state.departments.find((d) => d.id === a.departmentId));
  // PRD 14.3: never offered for the 14.2 list or for tool calls.
  const allowable = !!a.kind && !a.action && !alwaysAsks(a.kind);
  const level3 = (floor?.trust ?? 1) >= 3;
  const [localEditing, setLocalEditing] = useState(false);
  const editing = editingProp ?? localEditing;
  const setEditing = onEdit ?? setLocalEditing;
  const [text, setText] = useState(a.content);
  const [open, setOpen] = useState(!compact);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (active && scroll) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active, scroll]);

  const dept = spec(a.departmentId);
  // Right-click repeats the buttons on the card; nothing lives only here.
  const ctx = useContextMenu(
    () => [
      { label: t("Approve"), run: () => void decide(a.id, true) },
      { label: t("Edit"), run: () => (setOpen(true), setEditing(true)) },
      { label: t("Reject"), run: () => void decide(a.id, false) },
      { label: t("Copy the text"), run: () => void copyText(a.content), separated: true },
    ],
    a.title,
  );

  return (
    <article ref={ref} className={`approval card ${active ? "active" : ""}`} onClick={onFocus} {...ctx.bind} aria-label={t("{title}, from {floor}", { title: a.title, floor: t(dept.name) })}>
      <header className="approval-head">
        <span className="dot needs" aria-hidden />
        <div className="approval-title">
          <h3>{a.title}</h3>
          <p className="muted small">
            {t(dept.name)} · {t(dept.lead)}
          </p>
        </div>
        {compact && (
          <button className="btn btn-ghost btn-small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? t("Hide") : t("Show")}
          </button>
        )}
      </header>

      {open && (
        <>
          <p className={`source small ${a.source ? "" : "muted"}`}>
            {a.source
              ? t("Prepared with AI: {provider} · {model}{tokens} · the request left this computer", { provider: a.source.provider, model: a.source.model, tokens: a.source.inputTokens != null && a.source.outputTokens != null ? ` · ${t("{n} tokens", { n: (a.source.inputTokens + a.source.outputTokens).toLocaleString(locale()) })}` : "" })
              : t("Prepared from a template · no AI · nothing left this computer")}
          </p>
          <dl className="facts">
            <div>
              <dt>{t("What")}</dt>
              <dd>{t("Save this as a file in the {floor} folder", { floor: t(dept.name) })}</dd>
            </div>
            <div>
              <dt>{t("Who it affects")}</dt>
              <dd>{a.affects}</dd>
            </div>
            <div>
              <dt>{t("Why")}</dt>
              <dd>{a.reason}</dd>
            </div>
            <div>
              <dt>{t("Cost")}</dt>
              <dd>{a.source ? t("Already used: see the tokens above. Approving costs nothing.") : t("Nothing · made on this computer")}</dd>
            </div>
            <div>
              <dt>{t("Undo")}</dt>
              <dd>{a.canUndo ? t("Yes, it is only a file you can change or delete") : t("No")}</dd>
            </div>
          </dl>

          {editing ? (
            <textarea className="approval-edit" value={text} onChange={(e) => setText(e.target.value)} autoFocus rows={Math.min(20, text.split("\n").length + 2)} aria-label={t("Edit the content")} />
          ) : a.action ? (
            <>
              <p className="small">{t("Approving runs {tool} on “{server}” with these details. You can edit them first.", { tool: a.action.tool, server: a.action.server })}</p>
              <pre className="approval-content approval-json">{a.content}</pre>
            </>
          ) : (
            <Markdown className="approval-content" text={a.content} />
          )}

          <footer className="approval-actions">
            {editing ? (
              <>
                <button className="btn btn-primary" onClick={() => void decide(a.id, true, text)}>
                  {t("Approve my version")}
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setText(a.content);
                    setEditing(false);
                  }}
                >
                  {t("Cancel")}
                </button>
              </>
            ) : (
              <>
                <button className="btn btn-primary" onClick={() => void decide(a.id, true)}>
                  {t("Approve")}
                </button>
                <button className="btn" onClick={() => setEditing(true)}>
                  {t("Edit")}
                </button>
                <button className="btn btn-ghost" onClick={() => void decide(a.id, false)}>
                  {t("Reject")}
                </button>
                {allowable && (
                  <button
                    className="btn btn-ghost"
                    disabled={!level3}
                    title={level3 ? t("Approve this, and file {kind} without asking from now on", { kind: kindLabel(a.kind!) }) : t("Set this floor to level 3, Act with limits, first.")}
                    onClick={async () => {
                      if (await apply(() => backend.allowKind(a.departmentId, a.kind!, true))) void decide(a.id, true);
                    }}
                  >
                    {t("Always allow this kind")}
                  </button>
                )}
              </>
            )}
          </footer>
        </>
      )}
      {ctx.menu}
    </article>
  );
}
