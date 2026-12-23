import { useEffect, useRef, useState } from "react";
import { DEPARTMENTS } from "../domain/departments";
import type { Approval } from "../domain/types";
import { useStore, waiting } from "../store";
import { Markdown } from "../ui/Markdown";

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
          <h1 className="title page-title">Approvals</h1>
          <p className="muted">Agents prepare; you decide. Nothing on this desk has left your computer.</p>
        </div>
        {list.length > 0 && (
          <p className="muted small keys">
            <kbd>A</kbd> approve · <kbd>E</kbd> edit · <kbd>R</kbd> reject · <kbd>J</kbd>/<kbd>K</kbd> move
          </p>
        )}
      </header>

      {list.length === 0 ? (
        <div className="empty-state card">
          <h2 className="title">The desk is clear.</h2>
          <p className="muted">New drafts appear here when a floor prepares something for you.</p>
          <button className="btn btn-primary" onClick={() => go("tower")}>
            Back to the Tower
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
          <h2 className="section-h">Decided</h2>
          <ul className="plain">
            {decided.map((a) => (
              <li key={a.id}>
                <span className={a.status === "approved" ? "ok" : "muted"}>{a.status === "approved" ? "✓ Approved" : "✕ Rejected"}</span> · {a.title}
                <span className="muted"> · {DEPARTMENTS[a.departmentId].name}</span>
                {a.file && <span className="muted small"> · saved as {a.file}</span>}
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
    <article ref={ref} className={`approval card ${active ? "active" : ""}`} onClick={onFocus} aria-label={`${a.title}, from ${dept.name}`}>
      <header className="approval-head">
        <span className="dot needs" aria-hidden />
        <div className="approval-title">
          <h3>{a.title}</h3>
          <p className="muted small">
            {dept.name} · {dept.lead}
          </p>
        </div>
        {compact && (
          <button className="btn btn-ghost btn-small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? "Hide" : "Show"}
          </button>
        )}
      </header>

      {open && (
        <>
          <p className={`source small ${a.source ? "" : "muted"}`}>
            {a.source
              ? `Prepared with AI: ${a.source.provider} · ${a.source.model}${a.source.inputTokens != null && a.source.outputTokens != null ? ` · ${(a.source.inputTokens + a.source.outputTokens).toLocaleString()} tokens` : ""} · the request left this computer`
              : "Prepared from a template · no AI · nothing left this computer"}
          </p>
          <dl className="facts">
            <div>
              <dt>What</dt>
              <dd>Save this as a file in the {dept.name} folder</dd>
            </div>
            <div>
              <dt>Who it affects</dt>
              <dd>{a.affects}</dd>
            </div>
            <div>
              <dt>Why</dt>
              <dd>{a.reason}</dd>
            </div>
            <div>
              <dt>Cost</dt>
              <dd>{a.source ? "Already used: see the tokens above. Approving costs nothing." : "Nothing · made on this computer"}</dd>
            </div>
            <div>
              <dt>Undo</dt>
              <dd>{a.canUndo ? "Yes, it is only a file you can change or delete" : "No"}</dd>
            </div>
          </dl>

          {editing ? (
            <textarea className="approval-edit" value={text} onChange={(e) => setText(e.target.value)} autoFocus rows={Math.min(20, text.split("\n").length + 2)} aria-label="Edit the content" />
          ) : (
            <Markdown className="approval-content" text={a.content} />
          )}

          <footer className="approval-actions">
            {editing ? (
              <>
                <button className="btn btn-primary" onClick={() => void decide(a.id, true, text)}>
                  Approve my version
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setText(a.content);
                    setEditing(false);
                  }}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button className="btn btn-primary" onClick={() => void decide(a.id, true)}>
                  Approve
                </button>
                <button className="btn" onClick={() => setEditing(true)}>
                  Edit
                </button>
                <button className="btn btn-ghost" onClick={() => void decide(a.id, false)}>
                  Reject
                </button>
              </>
            )}
          </footer>
        </>
      )}
    </article>
  );
}
