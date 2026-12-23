import { useEffect, useMemo, useRef, useState } from "react";
import { backend } from "../backend";
import { DEPARTMENTS } from "../domain/departments";
import type { DepartmentId } from "../domain/types";
import { floors, useStore, waiting, type Screen } from "../store";
import { Wordmark, setTheme, useTheme } from "../ui/brand";
import { providerInfo } from "../domain/providers";
import { ApprovalsScreen } from "./Approvals";
import { AskPanel } from "./Ask";
import { SettingsScreen } from "./Settings";
import { SkillsScreen } from "./Skills";
import { UsageScreen } from "./Usage";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { FilesScreen } from "./Files";
import { TodayScreen } from "./Today";
import { TowerScreen } from "./TowerScreen";
import "./shell.css";

const NAV: { id: Screen; label: string; key: string }[] = [
  { id: "tower", label: "Tower", key: "1" },
  { id: "today", label: "Today", key: "2" },
  { id: "approvals", label: "Approvals", key: "3" },
  { id: "skills", label: "Skills", key: "4" },
  { id: "usage", label: "Usage", key: "5" },
  { id: "files", label: "Files", key: "6" },
  { id: "settings", label: "Settings", key: "7" },
];

export function Shell() {
  const { snapshot, screen, go, error, clearError, ask, ai, stopAi } = useStore();
  const [palette, setPalette] = useState(false);
  const pending = waiting(snapshot).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
      // Emergency stop (PRD X4): works from anywhere.
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void stopAi();
      }
      // Alt+1..4 jumps between screens without leaving the keyboard (PRD 17 accessibility).
      if (e.altKey && !e.ctrlKey) {
        const item = NAV.find((n) => n.key === e.key);
        if (item) {
          e.preventDefault();
          go(item.id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, stopAi]);

  if (!snapshot) return null;
  const company = snapshot.state.profile.name || "My Company";

  return (
    <div className="shell">
      <TopBar company={company} onAsk={() => setPalette(true)} />
      <nav className="sidebar" aria-label="Main">
        {NAV.map((n) => (
          <button key={n.id} className={`nav ${screen === n.id ? "on" : ""}`} aria-current={screen === n.id ? "page" : undefined} onClick={() => go(n.id)} title={`Alt+${n.key}`}>
            <span>{n.label}</span>
            {n.id === "approvals" && pending > 0 && <span className="badge" aria-label={`${pending} waiting`}>{pending}</span>}
          </button>
        ))}
        <div className="sidebar-foot">
          {ai?.provider && ai.model && ai.keys[ai.provider] ? (
            <p className="small">
              <span className="ok">●</span> AI: {providerInfo(ai.provider).name}
              <br />
              <code className="muted">{ai.model}</code>
            </p>
          ) : (
            <p className="muted small">
              No AI connected. Agents use templates.{" "}
              <button className="link" onClick={() => go("settings")}>
                Connect one
              </button>
            </p>
          )}
        </div>
      </nav>

      <main className="main" id="main">
        <ErrorBoundary key={screen}>
          {screen === "tower" && <TowerScreen />}
          {screen === "today" && <TodayScreen />}
          {screen === "approvals" && <ApprovalsScreen />}
          {screen === "skills" && <SkillsScreen />}
          {screen === "usage" && <UsageScreen />}
          {screen === "files" && <FilesScreen />}
          {screen === "settings" && <SettingsScreen />}
        </ErrorBoundary>
      </main>

      <StatusBar />

      {error && (
        <div className="toast" role="alert">
          <span>{error}</span>
          <button className="btn btn-ghost btn-small" onClick={clearError}>
            Dismiss
          </button>
        </div>
      )}
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {ask && <AskPanel />}
    </div>
  );
}

function TopBar({ company, onAsk }: { company: string; onAsk(): void }) {
  const theme = useTheme();
  const { simpleView, setSimpleView, closeCompany, ai, working, stopAi, resumeAi } = useStore();
  const [menu, setMenu] = useState(false);

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <Wordmark height={18} />
        <span className="hq">HQ</span>
      </div>
      <div className="company-switch">
        <button className="btn btn-ghost" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          {company} <span aria-hidden>▾</span>
        </button>
        {menu && (
          <div className="menu card" role="menu" onMouseLeave={() => setMenu(false)}>
            {backend.kind === "desktop" && (
              <button role="menuitem" onClick={() => backend.reveal().catch(() => {})}>
                Open the company folder
              </button>
            )}
            <button
              role="menuitem"
              onClick={() => {
                setMenu(false);
                void closeCompany();
              }}
            >
              Start another company…
              <span className="muted small">This company's files stay where they are.</span>
            </button>
          </div>
        )}
      </div>
      <button className="ask-bar" onClick={onAsk}>
        <span className="muted">Ask your company, or jump anywhere…</span>
        <kbd>Ctrl K</kbd>
      </button>
      <div className="topbar-tools">
        {ai?.stopped ? (
          <button className="btn btn-small btn-primary" onClick={() => void resumeAi()} title="AI work is stopped">
            Resume AI
          </button>
        ) : (
          <button
            className={`btn btn-small ${working ? "btn-danger" : "btn-ghost"}`}
            onClick={() => void stopAi()}
            title="Emergency stop: cancel all AI work now (Ctrl+Shift+S)"
          >
            ■ Stop AI
          </button>
        )}
        <button className="btn btn-ghost btn-small" aria-pressed={simpleView} onClick={() => setSimpleView(!simpleView)} title="A complete 2D view with the same functions">
          {simpleView ? "3D view" : "Simple view"}
        </button>
        <button className="btn btn-ghost btn-small" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}>
          ◐
        </button>
      </div>
    </header>
  );
}

function StatusBar() {
  const { snapshot, go } = useStore();
  const last = snapshot?.events[snapshot.events.length - 1];
  const pending = waiting(snapshot);
  return (
    <footer className="statusbar" aria-live="polite">
      {pending.length > 0 ? (
        <>
          <span className="dot needs" aria-hidden />
          <span>
            {pending.length} {pending.length === 1 ? "thing needs" : "things need"} you · {DEPARTMENTS[pending[0].departmentId].name}: {pending[0].title}
          </span>
          <button className="btn btn-small" onClick={() => go("approvals")}>
            Open
          </button>
        </>
      ) : (
        <>
          <span className="dot" aria-hidden />
          <span className="muted">{last ? last.summary : "All quiet."}</span>
        </>
      )}
    </footer>
  );
}

interface Command {
  label: string;
  hint: string;
  run(): void;
}

/** Ctrl+K: search, open, jump, or ask the company (PRD 9.3). */
function CommandPalette({ onClose }: { onClose(): void }) {
  const { snapshot, go, selectFloor, setSimpleView, simpleView, openAsk } = useStore();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const commands: Command[] = useMemo(() => {
    const list: Command[] = [
      ...NAV.map((n) => ({ label: n.label, hint: "Go to", run: () => go(n.id) })),
      ...floors(snapshot).map((f) => ({ label: f.name, hint: "Step into floor", run: () => selectFloor(f.id as DepartmentId, true) })),
      ...waiting(snapshot).map((a) => ({ label: a.title, hint: "Check", run: () => go("approvals") })),
      { label: simpleView ? "3D view" : "Simple view", hint: "Switch", run: () => setSimpleView(!simpleView) },
    ];
    const needle = q.trim().toLowerCase();
    const ask: Command = { label: needle ? `Ask your company: "${q.trim()}"` : "Ask your company…", hint: "AI", run: () => openAsk({ text: q.trim(), departmentId: null }) };
    if (!needle) return [ask, ...list];
    // Anything typed can become a request; matching shortcuts come first.
    return [...list.filter((c) => c.label.toLowerCase().includes(needle)), ask];
  }, [q, snapshot, go, selectFloor, setSimpleView, simpleView, openAsk]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => setActive(0), [q]);

  const run = (c?: Command) => {
    if (!c) return;
    c.run();
    onClose();
  };

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette card" role="dialog" aria-label="Ask or jump" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="palette-input"
          placeholder="Type a floor, a screen or a task…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") setActive((a) => Math.min(commands.length - 1, a + 1));
            if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
            if (e.key === "Enter") run(commands[active]);
          }}
          role="combobox"
          aria-expanded
          aria-controls="palette-list"
        />
        <ul id="palette-list" role="listbox">
          {commands.map((c, i) => (
            <li key={`${c.hint}-${c.label}`} role="option" aria-selected={i === active} className={i === active ? "on" : ""} onMouseEnter={() => setActive(i)} onClick={() => run(c)}>
              <span>{c.label}</span>
              <span className="muted small">{c.hint}</span>
            </li>
          ))}

        </ul>
      </div>
    </div>
  );
}
