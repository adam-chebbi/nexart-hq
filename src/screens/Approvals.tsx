import { useEffect, useRef, useState } from "react";
import { DEPARTMENTS } from "../domain/departments";
import type { Approval } from "../domain/types";
import { useStore, waiting } from "../store";
import { Markdown } from "../ui/Markdown";
import { t, locale } from "../i18n";
import "./connections.css";

export function ApprovalsScreen() {
  const { snapshot, decide, go } = useStore();
  const list = waiting(snapshot);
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
      if (k === "j" || e.key === "ArrowDown") setActive((a) => Math.min(list.length - 1, a + 1));
      else if (k === "k" || e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
      else if (k === "a") void decide(current.id, true);
      else if (k === "r") void decide(current.id, false);
      else if (k === "e") setEditing(current.id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, list.length, decide, editing]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Approvals")}</h1>
          <p className="muted">{t("Agents prepare; you decide. Nothing on this desk has left your computer.")}</p>
        </div>
        {list.length > 0 && (
          <p className="muted small keys">
            <kbd>A</kbd> {t("approve ·")}{" "}<kbd>E</kbd> {t("edit ·")}{" "}<kbd>R</kbd> {t("reject ·")}{" "}<kbd>J</kbd>/<kbd>K</kbd> {t("move")}
          </p>
        )}
      </header>

      {list.length === 0 ? (
        <div className="empty-state card">
          <h2 className="title">{t("The desk is clear.")}</h2>
          <p className="muted">{t("New drafts appear here when a floor prepares something for you.")}</p>
          <button className="btn btn-primary" onClick={() => go("tower")}>
            {t("Back to the Tower")}
          </button>
        </div>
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
                <span className={a.status === "approved" ? "ok" : "muted"}>{a.status === "approved" ? "✓ Approved" : "✕ Rejected"}</span> · {a.title}
                <span className="muted"> · {t(DEPARTMENTS[a.departmentId].name)}</span>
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
}

export function ApprovalCard({ approval: a, compact, active, editing: editingProp, onEdit, onFocus }: CardProps) {
  const decide = useStore((s) => s.decide);
  const [localEditing, setLocalEditing] = useState(false);
  const editing = editingProp ?? localEditing;
  const setEditing = onEdit ?? setLocalEditing;
  const [text, setText] = useState(a.content);
  const [open, setOpen] = useState(!compact);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const dept = DEPARTMENTS[a.departmentId];

  return (
    <article ref={ref} className={`approval card ${active ? "active" : ""}`} onClick={onFocus} aria-label={t("{title}, from {floor}", { title: a.title, floor: t(dept.name) })}>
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
              </>
            )}
          </footer>
        </>
      )}
    </article>
  );
}
