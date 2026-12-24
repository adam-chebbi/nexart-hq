// The Nexart HQ design kit: the few parts every screen is built from.
// Tokens live in kit.css; docs/DESIGN-KIT.md explains when to use what.

import { useEffect, useRef, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { create } from "zustand";
import { t } from "../i18n";
import "./kit.css";

export { Icon } from "./icons";

// ---------- page ----------

export function PageHead({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1 className="title page-title">{title}</h1>
        {lead && <p className="muted">{lead}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

// ---------- tabs ----------

export interface TabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  /** Count tone: "needs" uses sunrise (PRD 9.4: only for what needs the owner). */
  tone?: "needs" | "quiet";
}

/** Tabs with arrow keys, Home and End, as the ARIA pattern asks. */
export function Tabs<T extends string>({ items, value, onChange, label, className = "" }: { items: TabItem<T>[]; value: T; onChange(id: T): void; label: string; className?: string }) {
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = items.findIndex((x) => x.id === value);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % items.length;
    if (e.key === "ArrowLeft") next = (i - 1 + items.length) % items.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = items.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(items[next].id);
    (e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next])?.focus();
  };
  return (
    <div className={`kit-tabs ${className}`} role="tablist" aria-label={label} onKeyDown={onKey}>
      {items.map((x) => (
        <button key={x.id} role="tab" aria-selected={x.id === value} tabIndex={x.id === value ? 0 : -1} className={`kit-tab ${x.id === value ? "on" : ""}`} onClick={() => onChange(x.id)}>
          {x.label}
          {!!x.count && <Count n={x.count} tone={x.tone ?? "quiet"} />}
        </button>
      ))}
    </div>
  );
}

export function Count({ n, tone = "needs", label }: { n: number; tone?: "needs" | "quiet"; label?: string }) {
  if (!n) return null;
  return (
    <span className={`badge ${tone === "quiet" ? "badge-quiet" : ""}`} aria-label={label}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

// ---------- forms ----------

export function FormGrid({ children }: { children: ReactNode }) {
  return <div className="form-grid">{children}</div>;
}

export function Field({ label, hint, error, wide, children }: { label: string; hint?: string; error?: string | null; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`field ${wide ? "span2" : ""}`}>
      <span className="small">{label}</span>
      {children}
      {hint && !error && <span className="small muted field-hint">{hint}</span>}
      {error && (
        <span className="small field-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

// ---------- states ----------

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon" aria-hidden>{icon}</div>}
      <strong>{title}</strong>
      {body && <p className="muted small">{body}</p>}
      {action}
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-label={t("Loading…")}>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} style={{ width: `${92 - ((i * 17) % 35)}%` }} />
      ))}
    </div>
  );
}

/** Polite announcements for screen readers ("Sending…", "Saved"). */
export function Live({ text }: { text: string | null }) {
  return (
    <span className="sr-only" aria-live="polite">
      {text ?? ""}
    </span>
  );
}

// ---------- dialogs ----------

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside a dialog and gives focus back when it closes. */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active = true) {
  useEffect(() => {
    if (!active) return;
    const before = document.activeElement as HTMLElement | null;
    const box = ref.current;
    if (box && !box.contains(document.activeElement)) box.querySelector<HTMLElement>("[autofocus], " + FOCUSABLE)?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Tab" || !ref.current) return;
      const list = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [ref, active]);
}

export interface ConfirmRequest {
  title: string;
  /** What will happen, in plain words. */
  body?: string;
  /** The exact facts, one per line (to, amount, number…). */
  details?: string[];
  confirm: string;
  cancel?: string;
  tone?: "primary" | "danger";
}

interface ConfirmState {
  open: (ConfirmRequest & { resolve(ok: boolean): void }) | null;
}

const useConfirmStore = create<ConfirmState>(() => ({ open: null }));

/**
 * Our own confirm dialog, for every moment that is hard to undo: it shows
 * exactly what will happen, follows the theme and the language.
 */
export function confirmAction(req: ConfirmRequest): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirmStore.getState().open?.resolve(false);
    useConfirmStore.setState({ open: { ...req, resolve } });
  });
}

export function ConfirmHost() {
  const open = useConfirmStore((s) => s.open);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, !!open);
  if (!open) return null;
  const done = (ok: boolean) => {
    useConfirmStore.setState({ open: null });
    open.resolve(ok);
  };
  return (
    <div className="modal-back" onMouseDown={() => done(false)}>
      <div
        ref={box}
        className="modal card confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") done(false);
        }}
      >
        <h2 id="confirm-title" className="title">
          {open.title}
        </h2>
        <div id="confirm-body">
          {open.body && <p>{open.body}</p>}
          {open.details?.length ? (
            <ul className="confirm-details">
              {open.details.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="confirm-actions">
          <button className="btn btn-ghost" onClick={() => done(false)}>
            {open.cancel ?? t("Cancel")}
          </button>
          <button className={`btn ${open.tone === "danger" ? "btn-danger" : "btn-primary"}`} autoFocus onClick={() => done(true)}>
            {open.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
