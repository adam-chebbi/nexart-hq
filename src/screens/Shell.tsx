import { useEffect, useMemo, useRef, useState } from "react";
import { backend } from "../backend";
import { spec } from "../domain/departments";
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
import { SocialScreen } from "./Social";
import { ClientsScreen } from "./Clients";
import { MoneyScreen } from "./Money";
import { InboxScreen } from "./Inbox";
import { NAV, PLACES, placeOf, type Place } from "./nav";
import { ConnectionsScreen } from "./Connections";
import { ConfirmHost, Icon, Menu, Modal, Overlay, Tabs, ToastHost, useFocusTrap, type MenuItem } from "../design/kit";
import { warnings } from "../domain/finance";
import { QuickAiSetup } from "./QuickAiSetup";
import { useCompanion } from "../ui/companion";
import { t, tn } from "../i18n";
import { FilesScreen } from "./Files";
import { TodayScreen } from "./Today";
import { TowerScreen } from "./TowerScreen";
import { WorkScreen } from "./Work";
import { PeopleScreen } from "./People";
import { ConflictBanner, useTeamSync } from "./Team";
import { SHORTCUTS } from "./shortcuts";


const COLLAPSE_KEY = "nexart.sidebar";
const SMALL_WINDOW = 1100;

function readCollapsed(): boolean | null {
  try {
    const v = localStorage.getItem(COLLAPSE_KEY);
    return v === null ? null : v === "1";
  } catch {
    return null;
  }
}

/** The sidebar folds to icons: by choice (Ctrl+B) or by itself in a small window. */
function useSidebar() {
  const [chosen, setChosen] = useState<boolean | null>(readCollapsed);
  const [small, setSmall] = useState(() => window.innerWidth < SMALL_WINDOW);
  useEffect(() => {
    const onResize = () => setSmall(window.innerWidth < SMALL_WINDOW);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const collapsed = chosen ?? small;
  const toggle = () => {
    const next = !collapsed;
    setChosen(next);
    try {
      localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
    } catch {
      /* the choice lasts until the window closes */
    }
  };
  return { collapsed, toggle };
}

function typing(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export function Shell() {
  const { snapshot, screen, go, error, clearError, ask, ai, stopAi, aiSetup } = useStore();
  useCompanion();
  useTeamSync();
  const [palette, setPalette] = useState(false);
  const [keys, setKeys] = useState(false);
  const sidebar = useSidebar();
  const toggleRef = useRef(sidebar.toggle);
  toggleRef.current = sidebar.toggle;
  const pending = waiting(snapshot).length;
  const heads = snapshot ? warnings(snapshot).length : 0;
  const place = placeOf(screen);
  // Each place remembers its last screen, so Alt+2 returns where you were.
  const last = useRef<Partial<Record<Place, Screen>>>({});
  last.current[place] = screen;
  const goPlace = (p: Place) => go(last.current[p] ?? PLACES.find((x) => x.id === p)!.screens[0]);
  const counts: Partial<Record<Screen, number>> = { approvals: pending, money: heads };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleRef.current();
      }
      if ((e.key === "?" && !typing(e)) || e.key === "F1") {
        e.preventDefault();
        setKeys(true);
      }
      // Emergency stop (PRD X4): works from anywhere.
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void stopAi();
      }
      // Alt+1..4 jumps between the four places without leaving the keyboard (PRD 17 accessibility).
      if (e.altKey && !e.ctrlKey) {
        const item = PLACES.find((n) => n.key === e.key);
        if (item) {
          e.preventDefault();
          goPlaceRef.current(item.id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, stopAi]);
  const goPlaceRef = useRef(goPlace);
  goPlaceRef.current = goPlace;

  if (!snapshot) return null;
  const company = snapshot.state.profile.name || t("My Company");

  return (
    <div className={`shell ${sidebar.collapsed ? "collapsed" : ""}`}>
      <a className="skip-link" href="#main">
        {t("Skip to content")}
      </a>
      <TopBar company={company} onAsk={() => setPalette(true)} />
      <nav className="sidebar" aria-label={t("Main")}>
        {PLACES.map((p) => {
          const n = p.screens.reduce((sum, s) => sum + (counts[s] ?? 0), 0);
          return (
            <button
              key={p.id}
              className={`nav ${place === p.id ? "on" : ""}`}
              aria-current={place === p.id ? "page" : undefined}
              aria-label={sidebar.collapsed ? t(p.label) : undefined}
              onClick={() => goPlace(p.id)}
              data-tip={sidebar.collapsed ? `${t(p.label)} · Alt+${p.key}` : undefined}
              title={sidebar.collapsed ? undefined : `Alt+${p.key}`}
            >
              <span className="nav-label">
                <Icon name={p.icon} size={18} />
                <span className="nav-text">{t(p.label)}</span>
              </span>
              {n > 0 && (
                <span className="badge" aria-label={t("{n} waiting", { n })}>
                  {n}
                </span>
              )}
            </button>
          );
        })}
        <div className="sidebar-foot">
          {ai?.provider && ai.model && ai.keys[ai.provider] ? (
            <p className="small" title={`${providerInfo(ai.provider).name} · ${ai.model}`}>
              <span className="dot done" aria-hidden />{" "}
              <span className="foot-text">
                {t("AI: {name}", { name: providerInfo(ai.provider).name })}
                <br />
                <code className="muted truncate">{ai.model}</code>
              </span>
            </p>
          ) : (
            <p className="muted small">
              <span className="foot-text">{t("No AI connected. Agents use templates.")} </span>
              <button className="link" onClick={() => useStore.getState().openAiSetup(true)}>
                {t("Connect one")}
              </button>
            </p>
          )}
          <button
            className="btn btn-ghost btn-small btn-icon collapse-btn"
            onClick={sidebar.toggle}
            aria-label={sidebar.collapsed ? t("Show the menu labels") : t("Fold the menu")}
            aria-expanded={!sidebar.collapsed}
            data-tip={`${sidebar.collapsed ? t("Show the menu labels") : t("Fold the menu")} · Ctrl+B`}
          >
            <Icon name={sidebar.collapsed ? "expand" : "collapse"} />
          </button>
        </div>
      </nav>

      <main className="main" id="main">
        <PlaceBar place={place} screen={screen} counts={counts} />
        <ConflictBanner />
        <ErrorBoundary key={screen}>
          {screen === "tower" && <TowerScreen />}
          {screen === "today" && <TodayScreen />}
          {screen === "approvals" && <ApprovalsScreen />}
          {screen === "social" && <SocialScreen />}
          {screen === "clients" && <ClientsScreen />}
          {screen === "money" && <MoneyScreen />}
          {screen === "inbox" && <InboxScreen />}
          {screen === "skills" && <SkillsScreen />}
          {screen === "usage" && <UsageScreen />}
          {screen === "files" && <FilesScreen />}
          {screen === "settings" && <SettingsScreen />}
          {screen === "connections" && <ConnectionsScreen />}
          {screen === "tasks" && <WorkScreen />}
          {screen === "people" && <PeopleScreen />}
        </ErrorBoundary>
      </main>

      <StatusBar />

      <ToastHost
        extra={
          error && (
            <div className="toast toast-error" role="alert">
              <span>{error}</span>
              <button className="btn btn-ghost btn-small" onClick={clearError}>
                {t("Dismiss")}
              </button>
            </div>
          )
        }
      />
      {palette && <CommandPalette onClose={() => setPalette(false)} onKeys={() => setKeys(true)} />}
      {keys && <ShortcutsHelp onClose={() => setKeys(false)} />}
      {ask && <AskPanel />}
      {aiSetup && <QuickAiSetup />}
      <ConfirmHost />
    </div>
  );
}

/** The screens inside a place, as tabs. Hidden for a place with one screen. */
function PlaceBar({ place, screen, counts }: { place: Place; screen: Screen; counts: Partial<Record<Screen, number>> }) {
  const go = useStore((s) => s.go);
  const p = PLACES.find((x) => x.id === place)!;
  if (p.screens.length < 2) return null;
  const items = p.screens.map((id) => ({ id, label: t(NAV.find((n) => n.id === id)!.label), count: counts[id], tone: "needs" as const }));
  return (
    <div className="place-bar">
      <Tabs items={items} value={screen} onChange={go} label={t(p.label)} />
    </div>
  );
}

function TopBar({ company, onAsk }: { company: string; onAsk(): void }) {
  const theme = useTheme();
  const { simpleView, setSimpleView, closeCompany, ai, working, stopAi, resumeAi, lang, setLang } = useStore();
  const [menu, setMenu] = useState(false);
  const companyMenu: MenuItem[] = [
    ...(backend.kind === "desktop" ? [{ label: t("Open the company folder"), run: () => void backend.reveal().catch(() => {}) }] : []),
    { label: t("Start another company…"), hint: t("This company's files stay where they are."), run: () => void closeCompany(), separated: backend.kind === "desktop" },
  ];

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <Wordmark height={18} />
        <span className="hq">HQ</span>
      </div>
      <div className="company-switch">
        <button className="btn btn-ghost" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <span className="truncate">{company}</span> <Icon name="down" size={14} />
        </button>
        {menu && <Menu label={company} items={companyMenu} onClose={() => setMenu(false)} />}
      </div>
      <button className="ask-bar" onClick={onAsk}>
        <Icon name="search" />
        <span className="truncate">{t("Ask your company, or jump anywhere…")}</span>
        <kbd>Ctrl K</kbd>
      </button>
      <div className="topbar-tools">
        {ai?.stopped ? (
          <button className="btn btn-small btn-primary" onClick={() => void resumeAi()} title={t("AI work is stopped")}>
            {t("Resume AI")}
          </button>
        ) : (
          <button
            className={`btn btn-small ${working ? "btn-danger" : "btn-ghost"}`}
            onClick={() => void stopAi()}
            title={t("Emergency stop: cancel all AI work now (Ctrl+Shift+S)")}
          >
            <Icon name="stop" size={14} /> {t("Stop AI")}
          </button>
        )}
        <button className="btn btn-ghost btn-small" aria-pressed={simpleView} onClick={() => setSimpleView(!simpleView)} title={t("A complete 2D view with the same functions")}>
          {simpleView ? t("3D view") : t("Simple view")}
        </button>
        <button
          className="btn btn-ghost btn-small"
          onClick={() => setLang(lang === "fr" ? "en" : "fr")}
          aria-label={lang === "fr" ? "Switch to English" : "Passer en français"}
          title={lang === "fr" ? "English" : "Français"}
        >
          {lang === "fr" ? "EN" : "FR"}
        </button>
        <button
          className="btn btn-ghost btn-small btn-icon"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? t("Switch to the light theme") : t("Switch to the dark theme")}
          data-tip={theme === "dark" ? t("Switch to the light theme") : t("Switch to the dark theme")}
        >
          <Icon name={theme === "dark" ? "sun" : "moon"} />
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
            {tn(pending.length, "{n} thing needs you", "{n} things need you")} · {t("{floor}: {title}", { floor: t(spec(pending[0].departmentId).name), title: pending[0].title })}
          </span>
          <button className="btn btn-small" onClick={() => go("approvals")}>
            {t("Open")}
          </button>
        </>
      ) : (
        <>
          <span className="dot" aria-hidden />
          <span className="muted">{last ? last.summary : t("All quiet.")}</span>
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
function CommandPalette({ onClose, onKeys }: { onClose(): void; onKeys(): void }) {
  const { snapshot, go, selectFloor, setSimpleView, simpleView, openAsk } = useStore();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);

  const commands: Command[] = useMemo(() => {
    const list: Command[] = [
      { label: t("New invoice"), hint: t("Do"), run: () => go("money") },
      { label: t("Reply to email"), hint: t("Do"), run: () => go("inbox") },
      { label: t("Plan next week's posts"), hint: t("Do"), run: () => openAsk({ text: t("Plan next week's social posts, one per day, in our voice."), departmentId: "marketing" }) },
      { label: t("Review the drafts"), hint: t("Do"), run: () => go("approvals") },
      ...NAV.map((n) => ({ label: t(n.label), hint: t("Go to"), run: () => go(n.id) })),
      ...floors(snapshot).map((f) => ({ label: t(f.name), hint: t("Step into floor"), run: () => selectFloor(f.id as DepartmentId, true) })),
      ...waiting(snapshot).map((a) => ({ label: a.title, hint: t("Check"), run: () => go("approvals") })),
      { label: simpleView ? t("3D view") : t("Simple view"), hint: t("Switch"), run: () => setSimpleView(!simpleView) },
      { label: t("Print this page"), hint: "Ctrl+P", run: () => setTimeout(() => window.print(), 50) },
      { label: t("Keyboard shortcuts"), hint: "?", run: onKeys },
    ];
    const needle = q.trim().toLowerCase();
    const ask: Command = { label: needle ? t("Ask your company: “{q}”", { q: q.trim() }) : t("Ask your company…"), hint: t("AI"), run: () => openAsk({ text: q.trim(), departmentId: null }) };
    if (!needle) return [ask, ...list];
    // Anything typed can become a request; matching shortcuts come first.
    return [...list.filter((c) => c.label.toLowerCase().includes(needle)), ask];
  }, [q, snapshot, go, selectFloor, setSimpleView, simpleView, openAsk, onKeys]);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => setActive(0), [q]);

  const run = (c?: Command) => {
    if (!c) return;
    c.run();
    onClose();
  };

  return (
    <Overlay className="overlay-top" onDismiss={onClose}>
      <div ref={box} className="palette" role="dialog" aria-modal="true" aria-label={t("Ask or jump")} onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          className="palette-input"
          placeholder={t("Type a floor, a screen or a task…")}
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
    </Overlay>
  );
}

/** ? or F1: every shortcut on one page. */
function ShortcutsHelp({ onClose }: { onClose(): void }) {
  return (
    <Modal title={t("Keyboard shortcuts")} onClose={onClose} size="lg">
      <div className="shortcuts">
        {SHORTCUTS.map((g) => (
          <section key={g.group}>
            <h3 className="section-h">{t(g.group)}</h3>
            <dl>
              {g.keys.map(([k, what]) => (
                <div key={k + what} className="shortcut-row">
                  <dt>
                    <kbd>{k}</kbd>
                  </dt>
                  <dd>{t(what)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
