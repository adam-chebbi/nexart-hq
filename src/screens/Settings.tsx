import { useEffect, useMemo, useState } from "react";
import { backend, type LicenseStatus } from "../backend";
import { COST_LABEL, PROVIDERS, allowedUnderFreeOnly, providerInfo, sortModels, type ModelInfo, type ProviderId, type ProviderInfo } from "../domain/providers";
import { useStore } from "../store";
import type { LockStatus, UpdateInfo } from "../domain/types";
import { Markdown } from "../ui/Markdown";
import { openLink } from "../ui/links";
import { report } from "../ui/report";
import { getPrefs, notify, setPrefs, type CompanionPrefs } from "../ui/companion";
import { getAutoUpdate, setAutoUpdate } from "../ui/UpdatePopup";
import { LANGS, t, locale, fmtDate } from "../i18n";
import { Alert, confirmAction, Field, Pill, Tabs } from "../design/kit";
import { MyCompany, YourData } from "./MyCompany";

/** Anything you can use without paying shows in the success tone; paid stays neutral. */
const costTone = (c: string) => (c === "paid" ? "neutral" : "success");

type SettingsTab = "ai" | "company" | "plan" | "general" | "security" | "about";

// Known messages are translated; others (from providers or the system) are shown as they come.
const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

export function SettingsScreen() {
  const ai = useStore((s) => s.ai);
  const saveAi = useStore((s) => s.saveAi);
  const [open, setOpen] = useState<ProviderId | null>(ai?.provider ?? null);
  const [tab, setTab] = useState<SettingsTab>("ai");

  if (!ai) return <div className="page muted">{t("Loading settings…")}</div>;
  const active = ai.provider ? providerInfo(ai.provider) : null;

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Settings")}</h1>
          <p className="muted">{t("AI providers. Nexart HQ installs no AI engine: your agents use the provider you connect, with your own key.")}</p>
        </div>
      </header>
      <Tabs<SettingsTab>
        className="settings-tabs"
        label={t("Settings")}
        value={tab}
        onChange={setTab}
        items={[
          { id: "ai" as SettingsTab, label: t("AI") },
          { id: "company" as SettingsTab, label: t("My company") },
          { id: "plan" as SettingsTab, label: t("Plan") },
          { id: "general" as SettingsTab, label: t("Language and notifications") },
          { id: "security" as SettingsTab, label: t("Security and backups") },
          { id: "about" as SettingsTab, label: t("Updates and about") },
        ]}
      />
      {tab === "ai" && (
        <>

      <section className="card ai-active">
        <div>
          <h2 className="section-h">{t("Your agents use")}</h2>
          {active && ai.model ? (
            <p className="ai-active-line">
              <strong>{active.name}</strong> · <code>{ai.model}</code> <CostBadge provider={active.id} model={ai.model} />
            </p>
          ) : (
            <>
              <p className="ai-active-line muted">{t("No AI yet. Agents use templates until you connect a provider below.")}</p>
              <button className="btn btn-primary btn-small" onClick={() => useStore.getState().openAiSetup(true)}>
                {t("Get a free AI key in 2 minutes")}
              </button>
            </>
          )}
          <p className="muted small">{t("When an agent uses AI, the Company Brief, the floor's charter and your request are sent to that provider. Each draft shows where it was made.")}</p>
        </div>
        <label className="switch">
          <input type="checkbox" checked={ai.freeOnly} onChange={(e) => void saveAi({ freeOnly: e.target.checked })} />
          <span>
            <strong>{t("Free only")}</strong>
            <span className="muted small">
              {ai.freeOnly ? t("On: only models with the Free badge, free tiers and your own router can be used.") : t("Off: paid models can be used. The provider bills you directly.")}
            </span>
          </span>
        </label>
      </section>

      <h2 className="section-h">{t("Providers")}</h2>
      <div className="providers">
        {PROVIDERS.map((p) => (
          <button key={p.id} className={`provider card ${open === p.id ? "on" : ""}`} aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
            <span className="provider-top">
              <strong>{t(p.name)}</strong>
              <Pill tone={costTone(p.cost)}>{t(COST_LABEL[p.cost])}</Pill>
            </span>
            <span className="muted small">{t(p.blurb)}</span>
            <span className="provider-state small">
              {ai.keys[p.id] ? <span className="ok">{t("● Key saved")}</span> : <span className="muted">{t("Not connected")}</span>}
              {ai.provider === p.id && <span className="in-use">{t("In use")}</span>}
            </span>
          </button>
        ))}
      </div>

      {open && <ProviderPanel key={open} info={providerInfo(open)} />}
        </>
      )}
      {tab === "plan" && <Plan />}
      {tab === "general" && (
        <>
          <Language />
          <Companion />
        </>
      )}
      {tab === "security" && (
        <>
          <Security />
          <Backups />
          <YourData />
        </>
      )}
      {tab === "company" && <MyCompany />}
      {tab === "about" && (
        <>
          <Updates />
          <About />
        </>
      )}
    </div>
  );
}

/** PRD X8: a daily copy of the company state, kept for 14 days. */
function Backups() {
  const apply = useStore((s) => s.apply);
  const [days, setDays] = useState<number[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    backend.backups().then(setDays, () => setDays([]));
  }, []);
  if (backend.kind !== "desktop") return null;
  const label = (d: number) => new Date(d * 864e5).toLocaleDateString(locale(), { dateStyle: "full" });
  return (
    <section className="card settings-block">
      <h2 className="section-h">{t("Backups")}</h2>
      <p className="muted small">
        {t("Before the first change of each day, the company state, its log and the Company Brief are copied to")}{" "}<code>.nexart/backups</code>{t(". The last 14 days are kept. Putting a backup back first saves the present state, so it can be undone.")}
      </p>
      {days && days.length === 0 && <p className="muted small">{t("No backups yet. The first one is made tomorrow, before the first change.")}</p>}
      <ul className="plain">
        {[...(days ?? [])].reverse().map((d) => (
          <li key={d} className="backup-row">
            <span>{label(d)}</span>
            <button
              className="btn btn-small"
              onClick={async () => {
                if (!(await confirmAction({ title: t("Put back this backup?"), body: t("Put back the backup from {day}? The present state is saved first.", { day: label(d) }), confirm: t("Put back") }))) return;
                if (await apply(() => backend.restore(d))) setNote(t("The backup from {day} is back.", { day: label(d) }));
              }}
            >
              {t("Put back")}
            </button>
          </li>
        ))}
      </ul>
      {note && <p className="small">{note}</p>}
    </section>
  );
}

interface ThirdParty {
  generated: string;
  npm: { name: string; version: string; license: string }[];
  rust: { name: string; version: string; license: string }[];
}

/** The 3D models in the Tower (public/models/CREDITS.txt). */
const ASSETS = [
  { name: "KayKit Furniture Bits (Kay Lousberg)", version: "1.0", license: "CC0-1.0" },
  { name: "KayKit Adventurers, mug (Kay Lousberg)", version: "1.0", license: "CC0-1.0" },
  { name: "Kenney City Builder Kit, trees and fountain", version: "1.0", license: "CC0-1.0" },
];

/** PRD O2: every open-source part the app ships with, and its license. */
function About() {
  const [list, setList] = useState<ThirdParty | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (show && !list) import("../generated/third-party.json").then((m) => setList(m.default as ThirdParty), () => setList(null));
  }, [show, list]);
  return (
    <section className="card settings-block">
      <h2 className="section-h">{t("About Nexart HQ")}</h2>
      <p className="small">
        {t("Version {v}. Your company lives in plain files on this computer. Keys stay in the system vault. Nothing is sent anywhere except the AI requests you make, to the provider you chose.", { v: __APP_VERSION__ })}
      </p>
      <div className="form-actions">
        <button className="btn btn-small" onClick={() => setShow((s) => !s)}>
          {show ? t("Hide open-source parts") : t("Show open-source parts")}
        </button>
        <button className="btn btn-small" onClick={() => report("idea", t("Feedback"))}>
          {t("Send feedback")}
        </button>
        <button className="btn btn-small" onClick={() => report("bug", t("Something does not work"))}>
          {t("Report a problem")}
        </button>
      </div>
      {show && list && (
        <div className="oss">
          <p className="muted small">
            {t("{n} parts, checked {date}. Thank you to everyone who made them.", { n: list.npm.length + list.rust.length, date: list.generated })}
          </p>
          <table className="usage-table">
            <thead>
              <tr>
                <th>{t("Part")}</th>
                <th>{t("Version")}</th>
                <th>{t("License")}</th>
              </tr>
            </thead>
            <tbody>
              {[...ASSETS, ...list.npm, ...list.rust].map((p) => (
                <tr key={`${p.name}@${p.version}`}>
                  <td>{p.name}</td>
                  <td className="muted">{p.version}</td>
                  <td className="muted">{p.license}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CostBadge({ provider, model }: { provider: ProviderId; model: string }) {
  const cost = providerInfo(provider).cost;
  if (cost === "free-models") {
    return allowedUnderFreeOnly(provider, { id: model, name: model, free: model.endsWith(":free"), contextLength: null }) ? <Pill tone="success">{t("Free")}</Pill> : <Pill>{t("Paid")}</Pill>;
  }
  return <Pill tone={costTone(cost)}>{t(COST_LABEL[cost])}</Pill>;
}

function ProviderPanel({ info }: { info: ProviderInfo }) {
  const { ai, setAi, saveAi } = useStore();
  const [key, setKey] = useState("");
  const [url, setUrl] = useState(ai?.urls[info.id] ?? info.defaultUrl);
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(ai?.provider === info.id ? (ai.model ?? "") : info.suggestedModel);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const hasKey = !!ai?.keys[info.id];
  const freeOnly = ai?.freeOnly ?? true;

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setNote({ ok: false, text: message(e) });
    } finally {
      setBusy(null);
    }
  };

  const loadModels = () =>
    run("models", async () => {
      const list = sortModels(await backend.aiModels(info.id));
      setModels(list);
      if (!list.length) setNote({ ok: false, text: t("{provider} returned no chat models.", { provider: info.name }) });
    });

  // Load the live list as soon as a key exists, so Free badges are current.
  useEffect(() => {
    if (hasKey && backend.kind === "desktop") void loadModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasKey]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (models ?? []).filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
  }, [models, query]);
  const freeCount = (models ?? []).filter((m) => m.free).length;

  const use = (model: string) =>
    run("use", async () => {
      const found = models?.find((m) => m.id === model) ?? { id: model, name: model, free: model.endsWith(":free"), contextLength: null };
      if (freeOnly && !allowedUnderFreeOnly(info.id, found)) {
        throw new Error(t("\"Free only\" is on and {model} is not free. Choose a model with the Free badge, or turn off \"Free only\" above.", { model }));
      }
      await saveAi({ provider: info.id, model });
      setNote({ ok: true, text: t("Your agents now use {provider} · {model}.", { provider: info.name, model }) });
    });

  const test = (model: string) =>
    run("test", async () => {
      const reply = await backend.aiChat({
        provider: info.id,
        model,
        system: "You check a connection. Reply with exactly: Connected.",
        messages: [{ role: "user", content: "Are you there?" }],
      });
      const tokens = reply.inputTokens != null && reply.outputTokens != null ? ` · ${t("{n} tokens", { n: reply.inputTokens + reply.outputTokens })}` : "";
      setNote({ ok: true, text: t("{model} answered: \"{text}\"{tokens}", { model: reply.model, text: reply.text.trim().slice(0, 80), tokens }) });
    });

  const providerAllowed = !freeOnly || info.cost !== "paid";

  return (
    <section className="card panel" aria-label={t("{name} settings", { name: t(info.name) })}>
      <header className="panel-head">
        <div>
          <h2 className="title">{t(info.name)}</h2>
          <p className="muted">{t(info.blurb)}</p>
        </div>
        <Pill tone={costTone(info.cost)}>{t(COST_LABEL[info.cost])}</Pill>
      </header>

      {info.note && <p className="small note">{t(info.note)}</p>}
      {!providerAllowed && (
        <Alert tone="warning">{t("This provider is paid. \"Free only\" is on, so it cannot be used until you turn that off. You can still save a key.")}</Alert>
      )}

      {info.editableUrl && (
        <label className="field">
          <span>{t("Address")}</span>
          <input
            value={url}
            placeholder={info.defaultUrl}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => ai && url !== (ai.urls[info.id] ?? "") && void saveAi({ urls: { ...ai.urls, [info.id]: url.trim() } })}
          />
        </label>
      )}

      <div className="field">
        <span>{t("API key")}</span>
        {hasKey ? (
          <div className="row">
            <span className="ok small">{t("● Saved in the system vault. It is never shown again or written to a file.")}</span>
            <button
              className="btn btn-ghost btn-small"
              onClick={() =>
                run("forget", async () => {
                  setAi(await backend.aiForgetKey(info.id));
                  setModels(null);
                  if (ai?.provider === info.id) await saveAi({ provider: null, model: null });
                })
              }
            >
              {t("Forget key")}
            </button>
          </div>
        ) : (
          <div className="row">
            <input type="password" autoComplete="off" spellCheck={false} placeholder={t(info.keyHint)} value={key} onChange={(e) => setKey(e.target.value)} />
            <button
              className="btn btn-primary"
              disabled={!key.trim() || busy !== null}
              onClick={() =>
                run("key", async () => {
                  setAi(await backend.aiSetKey(info.id, key));
                  setKey("");
                })
              }
            >
              {t("Save key")}
            </button>
          </div>
        )}
        {info.keyUrl && (
          <button className="link small" onClick={() => openLink(info.keyUrl as string)}>
            {info.id === "omniroute" ? t("OmniRoute on GitHub") : t("Get a {name} key", { name: t(info.name) })}
          </button>
        )}
      </div>

      {hasKey && (
        <div className="field">
          <span>
            {t("Model")}
            {models && info.cost === "free-models" && <span className="muted small"> · {t("{n} free right now, from {name}'s live prices", { n: freeCount, name: info.name })}</span>}
          </span>
          {models && models.length > 0 && (
            <>
              <input placeholder={t("Search models")} value={query} onChange={(e) => setQuery(e.target.value)} />
              <ul className="models" role="listbox" aria-label={t("Models")}>
                {shown.slice(0, 200).map((m) => {
                  const allowed = !freeOnly || allowedUnderFreeOnly(info.id, m);
                  const current = ai?.provider === info.id && ai.model === m.id;
                  return (
                    <li key={m.id} role="option" aria-selected={current} className={`${current ? "on" : ""} ${allowed ? "" : "blocked"}`}>
                      <span className="model-name">
                        <strong>{m.name}</strong>
                        <code className="muted small">{m.id}</code>
                      </span>
                      {m.free && <Pill tone="success">{t("Free")}</Pill>}
                      {m.contextLength && <span className="muted small">{Math.round(m.contextLength / 1000)}K</span>}
                      {allowed ? (
                        <span className="model-actions">
                          <button className="btn btn-ghost btn-small" disabled={busy !== null} onClick={() => test(m.id)}>
                            {t("Test")}
                          </button>
                          <button className="btn btn-small" disabled={busy !== null || current} onClick={() => use(m.id)}>
                            {current ? t("In use") : t("Use")}
                          </button>
                        </span>
                      ) : (
                        <span className="muted small">{t("Not free")}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {shown.length > 200 && <p className="muted small">{t("Showing 200 of {n}. Search to narrow the list.", { n: shown.length })}</p>}
            </>
          )}
          <div className="row">
            <input placeholder={t("Or type a model id")} value={manual} onChange={(e) => setManual(e.target.value)} />
            <button className="btn btn-ghost" disabled={!manual.trim() || busy !== null} onClick={() => test(manual.trim())}>
              {t("Test")}
            </button>
            <button className="btn" disabled={!manual.trim() || busy !== null} onClick={() => use(manual.trim())}>
              {t("Use")}
            </button>
            <button className="btn btn-ghost" disabled={busy !== null} onClick={loadModels}>
              {busy === "models" ? t("Loading…") : t("Reload list")}
            </button>
          </div>
        </div>
      )}

      {busy && busy !== "models" && <p className="muted small">{t("Working…")}</p>}
      {note && (
        <p className={`small ${note.ok ? "ok" : "error"}`} role="status">
          {note.text}
        </p>
      )}
    </section>
  );
}

function Language() {
  const { lang, setLang } = useStore();
  return (
    <section className="card settings-block">
      <h2 className="section-h">{t("Language")}</h2>
      <div className="budget-row">
        {LANGS.map((l) => (
          <label key={l.id} className="check" lang={l.id}>
            <input type="radio" name="lang" checked={lang === l.id} onChange={() => setLang(l.id)} />
            {l.name}
          </label>
        ))}
      </div>
      {lang === "ar" && <p className="small">{t("Arabic is in beta: screens not translated yet show in English.")}</p>}
      <p className="muted small">{t("Agents write in the language of your Company Brief unless you ask otherwise.")}</p>
    </section>
  );
}

/** PRD X9: a password for the company records. */
function Security() {
  const { apply } = useStore();
  const [status, setStatus] = useState<LockStatus | null>(null);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [remember, setRemember] = useState(false);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const refresh = () => backend.lockStatus().then(setStatus, () => setStatus(null));
  useEffect(() => {
    void refresh();
  }, []);
  if (backend.kind !== "desktop" || !status?.open) return null;

  const enable = async () => {
    if (pw !== pw2) return setNote(t("The two passwords are not the same."));
    if (await apply(() => backend.lockEnable(pw, remember))) {
      setPw("");
      setPw2("");
      setNote(t("Locked. The records are encrypted on disk."));
      void refresh();
    }
  };
  const disable = async () => {
    if (await apply(() => backend.lockDisable(pw))) {
      setPw("");
      setNote(t("The password was removed. The records are plain files again."));
      void refresh();
    }
  };

  return (
    <section className="card settings-block">
      <h2 className="section-h">{t("Password lock")}</h2>
      <p className="muted small">
        {t("Encrypts the company records in .nexart (approvals, log, usage, saved answers, backups) with a password. The Markdown files you read and edit stay plain, so any app can open them.")}
      </p>
      {status.encrypted ? (
        <>
          <p className="small">
            <span className="ok">●</span> {t("This company is locked with a password.")}{" "}
            {status.remembered ? t("The key is remembered on this computer.") : t("The password is asked at every start.")}
          </p>
          <div className="budget-row">
            <button className="btn btn-small" onClick={() => void backend.lockNow().then(() => window.location.reload())}>
              {t("Lock now")}
            </button>
            <input type="password" placeholder={t("Password")} value={pw} onChange={(e) => setPw(e.target.value)} aria-label={t("Password")} />
            <button className="btn btn-small btn-ghost" disabled={!pw} onClick={() => void disable()}>
              {t("Remove the password")}
            </button>
          </div>
        </>
      ) : (
        <form
          className="lock-form"
          onSubmit={(e) => {
            e.preventDefault();
            void enable();
          }}
        >
          <input type="password" autoComplete="new-password" placeholder={t("New password (8 characters or more)")} value={pw} onChange={(e) => setPw(e.target.value)} aria-label={t("New password")} />
          <input type="password" autoComplete="new-password" placeholder={t("The same password again")} value={pw2} onChange={(e) => setPw2(e.target.value)} aria-label={t("The same password again")} />
          <label className="check small">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            {t("Remember on this computer (the key is kept in the system vault)")}
          </label>
          <label className="check small">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            {t("I understand: if I forget this password, the records cannot be recovered. Nobody can reset it.")}
          </label>
          <button className="btn btn-primary btn-small" disabled={pw.length < 8 || !sure}>
            {t("Lock with this password")}
          </button>
        </form>
      )}
      {note && <p className="small">{note}</p>}
    </section>
  );
}

/** STRATEGY §2.7: the morning brief and the tray. */
function Companion() {
  const [prefs, set] = useState(getPrefs);
  const [note, setNote] = useState<string | null>(null);
  if (backend.kind !== "desktop") return null;
  const change = (patch: Partial<CompanionPrefs>) => {
    const next = { ...prefs, ...patch };
    set(next);
    void setPrefs(next).then((why) => setNote(why));
  };
  const mac = navigator.userAgent.includes("Mac");
  return (
    <section className="card settings-block">
      <h2 className="section-h">{t("Notifications")}</h2>
      <label className="check">
        <input type="checkbox" checked={prefs.brief} onChange={(e) => change({ brief: e.target.checked })} />
        <span>{t("Morning brief: one notification a day with what needs you")}</span>
      </label>
      <div className="budget-row">
        <label className="small" htmlFor="brief-time">
          {t("At")}
        </label>
        <input id="brief-time" type="time" value={prefs.time} disabled={!prefs.brief} onChange={(e) => change({ time: e.target.value || "08:30" })} />
        <button className="btn btn-small" onClick={() => void notify(t("Nexart HQ"), t("Notifications work. You will get one brief a day, no more.")).then((ok) => setNote(ok ? null : t("Notifications are blocked. Allow them for Nexart HQ in your system settings.")))}>
          {t("Send a test")}
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={prefs.keepInTray} onChange={(e) => change({ keepInTray: e.target.checked })} />
        <span>
          {t("Keep running in the tray when the window is closed")}
          <br />
          <span className="muted small">{t("So the brief can arrive. Quit from the tray icon to close the app completely.")}</span>
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={prefs.shortcut} onChange={(e) => change({ shortcut: e.target.checked })} />
        <span>
          {t("Open “Ask your company” from anywhere with {keys}", { keys: mac ? "⌘ ⇧ Space" : "Ctrl+Shift+Space" })}
          <br />
          <span className="muted small">{t("Works even when another app is in front.")}</span>
        </span>
      </label>
      {note && <p className="small error">{note}</p>}
    </section>
  );
}

/** PRD X7: signed updates. */
function Updates() {
  const [auto, setAuto] = useState(getAutoUpdate);
  const [state, setState] = useState<{ kind: "idle" | "checking" | "none" | "found" | "installing" | "error"; info?: UpdateInfo; error?: string }>({ kind: "idle" });
  if (backend.kind !== "desktop") return null;
  const check = () => {
    setState({ kind: "checking" });
    backend.updateCheck().then(
      (info) => setState(info ? { kind: "found", info } : { kind: "none" }),
      (e: unknown) => setState({ kind: "error", error: message(e) }),
    );
  };
  return (
    <section className="card settings-block">
      <h2 className="section-h">{t("Updates")}</h2>
      <p className="muted small">{t("Updates are signed. The app installs one only if its signature matches the key built into this version. Your company files are not touched.")}</p>
      <label className="check">
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => {
            setAuto(e.target.checked);
            setAutoUpdate(e.target.checked);
          }}
        />
        <span>
          {t("Install updates automatically")}
          <br />
          <span className="muted small">{auto ? t("On: a new version installs after a 15-second notice you can cancel.") : t("Off: a popup tells you when a new version is found, and you choose when to install it.")}</span>
        </span>
      </label>
      <div className="budget-row">
        <button className="btn btn-small" disabled={state.kind === "checking" || state.kind === "installing"} onClick={check}>
          {state.kind === "checking" ? t("Checking…") : t("Check for updates")}
        </button>
        {state.kind === "none" && <span className="small">{t("Nexart HQ is up to date.")}</span>}
        {state.kind === "error" && <span className="small muted">{state.error}</span>}
        {state.kind === "found" && state.info && (
          <>
            <span className="small">{t("Version {v} is ready (you have {c}).", { v: state.info.version, c: state.info.current })}</span>
            <button
              className="btn btn-primary btn-small"
              onClick={() => {
                setState({ ...state, kind: "installing" });
                backend.updateInstall().catch((e: unknown) => setState({ kind: "error", error: message(e) }));
              }}
            >
              {t("Install and restart")}
            </button>
          </>
        )}
        {state.kind === "installing" && <span className="small">{t("Downloading and checking the signature…")}</span>}
      </div>
      {state.kind === "found" && state.info?.notes && <Markdown className="skill-preview" text={state.info.notes} />}
    </section>
  );
}

/** STRATEGY §6: Free and Pro. Keys are checked on this computer; no server. */
function Plan() {
  const [st, setSt] = useState<LicenseStatus | null>(null);
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    backend.licenseStatus().then(setSt, () => setSt(null));
  }, []);
  if (!st) return null;
  const lic = st.license;
  const activate = async () => {
    setError(null);
    try {
      setSt(await backend.licenseActivate(key));
      setKey("");
    } catch (e) {
      setError(message(e));
    }
  };
  return (
    <section className="card settings-block plan">
      <h2 className="section-h">{st.pro ? t("Pro") : t("Free plan")}</h2>
      {st.pro && lic ? (
        <>
          <p>
            {t("Thank you, {name}.", { name: lic.name })}{" "}
            {lic.until ? t("Pro until {date}.", { date: fmtDate(Date.parse(lic.until)) }) : t("Pro for life.")}
          </p>
          <p className="muted small">{t("Order {order} · checked on this computer, no account needed.", { order: lic.order })}</p>
          <button
            className="btn btn-ghost btn-small"
            onClick={async () => {
              if (await confirmAction({ title: t("Remove the Pro key from this computer?"), body: t("You can add it again at any time."), confirm: t("Remove"), tone: "danger" })) setSt(await backend.licenseRemove());
            }}
          >
            {t("Remove the key")}
          </button>
        </>
      ) : (
        <>
          {st.expired && lic && <Alert tone="warning">{t("Your Pro year ended on {date}. Everything you made stays; the free limits apply again.", { date: fmtDate(Date.parse(lic.until!)) })}</Alert>}
          <ul className="plan-compare">
            <li>
              <strong>{t("Free")}</strong>
              <span className="muted small">{t("Every floor, Ask, Approvals, Inbox, Social, Clients and skills. {docs} invoices and quotes a month, {conn} connections.", { docs: st.freeDocsPerMonth, conn: st.freeConnections })}</span>
            </li>
            <li>
              <strong>{t("Pro")}</strong>
              <span className="muted small">{t("No limits on documents and connections, plus every Pro feature as it arrives: playbooks, the weekly Board meeting, memory from your edits, sync through your own cloud folder.")}</span>
            </li>
          </ul>
          {PRO_URL && (
            <button className="btn btn-primary btn-small" onClick={() => openLink(PRO_URL)}>
              {t("Get Pro")}
            </button>
          )}
          <Field label={t("Your Pro key")} hint={t("Paste the key from your purchase email. It is checked on this computer.")} error={error}>
            <textarea rows={3} value={key} onChange={(e) => setKey(e.target.value)} spellCheck={false} placeholder="NEXART-PRO.…" />
          </Field>
          <div>
            <button className="btn btn-small" disabled={!key.trim() || backend.kind !== "desktop"} onClick={() => void activate()}>
              {t("Activate")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** Where Pro is sold (Gumroad or Contra). Set VITE_PRO_URL at build time. */
const PRO_URL: string = import.meta.env.VITE_PRO_URL ?? "";
