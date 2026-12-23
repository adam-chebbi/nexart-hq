import { useEffect, useMemo, useState } from "react";
import { backend } from "../backend";
import { COST_LABEL, PROVIDERS, allowedUnderFreeOnly, providerInfo, sortModels, type ModelInfo, type ProviderId, type ProviderInfo } from "../domain/providers";
import { useStore } from "../store";
import { openLink } from "../ui/links";
import "./settings.css";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SettingsScreen() {
  const ai = useStore((s) => s.ai);
  const saveAi = useStore((s) => s.saveAi);
  const [open, setOpen] = useState<ProviderId | null>(ai?.provider ?? null);

  if (!ai) return <div className="page muted">Loading settings…</div>;
  const active = ai.provider ? providerInfo(ai.provider) : null;

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <h1 className="title page-title">Settings</h1>
          <p className="muted">AI providers. Nexart HQ installs no AI engine: your agents use the provider you connect, with your own key.</p>
        </div>
      </header>

      <section className="card ai-active">
        <div>
          <h2 className="section-h">Your agents use</h2>
          {active && ai.model ? (
            <p className="ai-active-line">
              <strong>{active.name}</strong> · <code>{ai.model}</code> <CostBadge provider={active.id} model={ai.model} />
            </p>
          ) : (
            <p className="ai-active-line muted">No AI yet. Agents use templates until you connect a provider below.</p>
          )}
          <p className="muted small">When an agent uses AI, the Company Brief, the floor's charter and your request are sent to that provider. Each draft shows where it was made.</p>
        </div>
        <label className="switch">
          <input type="checkbox" checked={ai.freeOnly} onChange={(e) => void saveAi({ freeOnly: e.target.checked })} />
          <span>
            <strong>Free only</strong>
            <span className="muted small">
              {ai.freeOnly ? "On: only models with the Free badge, free tiers and your own router can be used." : "Off: paid models can be used. The provider bills you directly."}
            </span>
          </span>
        </label>
      </section>

      <h2 className="section-h">Providers</h2>
      <div className="providers">
        {PROVIDERS.map((p) => (
          <button key={p.id} className={`provider card ${open === p.id ? "on" : ""}`} aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
            <span className="provider-top">
              <strong>{p.name}</strong>
              <span className={`cost cost-${p.cost}`}>{COST_LABEL[p.cost]}</span>
            </span>
            <span className="muted small">{p.blurb}</span>
            <span className="provider-state small">
              {ai.keys[p.id] ? <span className="ok">● Key saved</span> : <span className="muted">Not connected</span>}
              {ai.provider === p.id && <span className="in-use">In use</span>}
            </span>
          </button>
        ))}
      </div>

      {open && <ProviderPanel key={open} info={providerInfo(open)} />}

      <Backups />
      <About />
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
  const label = (d: number) => new Date(d * 864e5).toLocaleDateString(undefined, { dateStyle: "full" });
  return (
    <section className="card settings-block">
      <h2 className="section-h">Backups</h2>
      <p className="muted small">
        Before the first change of each day, the company state, its log and the Company Brief are copied to <code>.nexart/backups</code>. The last 14 days are kept.
        Putting a backup back first saves the present state, so it can be undone.
      </p>
      {days && days.length === 0 && <p className="muted small">No backups yet. The first one is made tomorrow, before the first change.</p>}
      <ul className="plain">
        {[...(days ?? [])].reverse().map((d) => (
          <li key={d} className="backup-row">
            <span>{label(d)}</span>
            <button
              className="btn btn-small"
              onClick={async () => {
                if (!window.confirm(`Put back the backup from ${label(d)}? The present state is saved first.`)) return;
                if (await apply(() => backend.restore(d))) setNote(`The backup from ${label(d)} is back.`);
              }}
            >
              Put back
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

/** PRD O2: every open-source part the app ships with, and its license. */
function About() {
  const [list, setList] = useState<ThirdParty | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (show && !list) import("../generated/third-party.json").then((m) => setList(m.default as ThirdParty), () => setList(null));
  }, [show, list]);
  return (
    <section className="card settings-block">
      <h2 className="section-h">About Nexart HQ</h2>
      <p className="small">
        Version {__APP_VERSION__}. Your company lives in plain files on this computer. Keys stay in the system vault. Nothing is sent anywhere except the AI requests
        you make, to the provider you chose.
      </p>
      <button className="btn btn-small" onClick={() => setShow((s) => !s)}>
        {show ? "Hide" : "Show"} open-source parts
      </button>
      {show && list && (
        <div className="oss">
          <p className="muted small">
            {list.npm.length + list.rust.length} parts, checked {list.generated}. Thank you to everyone who made them.
          </p>
          <table className="usage-table">
            <thead>
              <tr>
                <th>Part</th>
                <th>Version</th>
                <th>License</th>
              </tr>
            </thead>
            <tbody>
              {[...list.npm, ...list.rust].map((p) => (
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
    return allowedUnderFreeOnly(provider, { id: model, name: model, free: model.endsWith(":free"), contextLength: null }) ? <span className="free-badge">Free</span> : <span className="cost cost-paid">Paid</span>;
  }
  return <span className={`cost cost-${cost}`}>{COST_LABEL[cost]}</span>;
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
      if (!list.length) setNote({ ok: false, text: `${info.name} returned no chat models.` });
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
        throw new Error(`"Free only" is on and ${model} is not free. Choose a model with the Free badge, or turn off "Free only" above.`);
      }
      await saveAi({ provider: info.id, model });
      setNote({ ok: true, text: `Your agents now use ${info.name} · ${model}.` });
    });

  const test = (model: string) =>
    run("test", async () => {
      const reply = await backend.aiChat({
        provider: info.id,
        model,
        system: "You check a connection. Reply with exactly: Connected.",
        messages: [{ role: "user", content: "Are you there?" }],
      });
      const tokens = reply.inputTokens != null && reply.outputTokens != null ? ` · ${reply.inputTokens + reply.outputTokens} tokens` : "";
      setNote({ ok: true, text: `${reply.model} answered: "${reply.text.trim().slice(0, 80)}"${tokens}` });
    });

  const providerAllowed = !freeOnly || info.cost !== "paid";

  return (
    <section className="card panel" aria-label={`${info.name} settings`}>
      <header className="panel-head">
        <div>
          <h2 className="title">{info.name}</h2>
          <p className="muted">{info.blurb}</p>
        </div>
        <span className={`cost cost-${info.cost}`}>{COST_LABEL[info.cost]}</span>
      </header>

      {info.note && <p className="small panel-note">{info.note}</p>}
      {!providerAllowed && (
        <p className="small panel-warn">
          This provider is paid. "Free only" is on, so it cannot be used until you turn that off. You can still save a key.
        </p>
      )}

      {info.editableUrl && (
        <label className="field">
          <span>Address</span>
          <input
            value={url}
            placeholder={info.defaultUrl}
            onChange={(e) => setUrl(e.target.value)}
            onBlur={() => ai && url !== (ai.urls[info.id] ?? "") && void saveAi({ urls: { ...ai.urls, [info.id]: url.trim() } })}
          />
        </label>
      )}

      <div className="field">
        <span>API key</span>
        {hasKey ? (
          <div className="row">
            <span className="ok small">● Saved in the system vault. It is never shown again or written to a file.</span>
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
              Forget key
            </button>
          </div>
        ) : (
          <div className="row">
            <input type="password" autoComplete="off" spellCheck={false} placeholder={info.keyHint} value={key} onChange={(e) => setKey(e.target.value)} />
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
              Save key
            </button>
          </div>
        )}
        {info.keyUrl && (
          <button className="link small" onClick={() => openLink(info.keyUrl as string)}>
            {info.id === "omniroute" ? "OmniRoute on GitHub" : `Get a ${info.name} key`}
          </button>
        )}
      </div>

      {hasKey && (
        <div className="field">
          <span>
            Model
            {models && info.cost === "free-models" && <span className="muted small"> · {freeCount} free right now, from {info.name}'s live prices</span>}
          </span>
          {models && models.length > 0 && (
            <>
              <input placeholder="Search models" value={query} onChange={(e) => setQuery(e.target.value)} />
              <ul className="models" role="listbox" aria-label="Models">
                {shown.slice(0, 200).map((m) => {
                  const allowed = !freeOnly || allowedUnderFreeOnly(info.id, m);
                  const current = ai?.provider === info.id && ai.model === m.id;
                  return (
                    <li key={m.id} role="option" aria-selected={current} className={`${current ? "on" : ""} ${allowed ? "" : "blocked"}`}>
                      <span className="model-name">
                        <strong>{m.name}</strong>
                        <code className="muted small">{m.id}</code>
                      </span>
                      {m.free && <span className="free-badge">Free</span>}
                      {m.contextLength && <span className="muted small">{Math.round(m.contextLength / 1000)}K</span>}
                      {allowed ? (
                        <span className="model-actions">
                          <button className="btn btn-ghost btn-small" disabled={busy !== null} onClick={() => test(m.id)}>
                            Test
                          </button>
                          <button className="btn btn-small" disabled={busy !== null || current} onClick={() => use(m.id)}>
                            {current ? "In use" : "Use"}
                          </button>
                        </span>
                      ) : (
                        <span className="muted small">Not free</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {shown.length > 200 && <p className="muted small">Showing 200 of {shown.length}. Search to narrow the list.</p>}
            </>
          )}
          <div className="row">
            <input placeholder="Or type a model id" value={manual} onChange={(e) => setManual(e.target.value)} />
            <button className="btn btn-ghost" disabled={!manual.trim() || busy !== null} onClick={() => test(manual.trim())}>
              Test
            </button>
            <button className="btn" disabled={!manual.trim() || busy !== null} onClick={() => use(manual.trim())}>
              Use
            </button>
            <button className="btn btn-ghost" disabled={busy !== null} onClick={loadModels}>
              {busy === "models" ? "Loading…" : "Reload list"}
            </button>
          </div>
        </div>
      )}

      {busy && busy !== "models" && <p className="muted small">Working…</p>}
      {note && (
        <p className={`small ${note.ok ? "ok" : "panel-warn"}`} role="status">
          {note.text}
        </p>
      )}
    </section>
  );
}
