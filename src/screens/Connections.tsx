import { useEffect, useState } from "react";
import { backend } from "../backend";
import { MODE_LABEL, TOOL_PRESETS, joinArgs, modeOf, splitArgs, type McpServer, type McpServerStatus, type ToolMode, type ToolPreset } from "../domain/tools";
import { t } from "../i18n";
import { EmptyState, Icon, PageHead, confirmAction } from "../ui/kit";
import "./money.css";
import "./connections.css";

// Settings → Connections (STRATEGY §5): MCP both ways, all local and free.

const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "tool";

interface Draft {
  id: string | null;
  name: string;
  command: string;
  args: string;
  env: string;
}

const EMPTY: Draft = { id: null, name: "", command: "", args: "", env: "" };

export function ConnectionsScreen() {
  return (
    <div className="page">
      <PageHead
        title={t("Connections")}
        lead={t("Connect free tools that speak MCP, the open standard for AI tools. They run as small programs on this computer. Tools that only read run by themselves; anything that changes things goes to the Approvals desk first. Stop AI closes every connection.")}
      />
      {backend.kind === "desktop" ? (
        <>
          <Connections />
          <ServeMcp />
        </>
      ) : (
        <EmptyState icon={<Icon name="connections" size={28} />} title={t("This works in the desktop app.")} body={t("Connections start small programs on your computer, so they need the desktop app.")} />
      )}
    </div>
  );
}

function Connections() {
  const [servers, setServers] = useState<McpServer[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    backend.mcpServers().then(setServers, () => setServers([]));
  }, []);
  if (backend.kind !== "desktop") return null;

  const run = async (key: string, f: () => Promise<McpServer[]>) => {
    setBusy(key);
    setError(null);
    try {
      setServers(await f());
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const fromPreset = (p: ToolPreset) => setDraft({ id: null, name: t(p.name), command: p.command, args: joinArgs(p.args), env: (p.envKeys ?? []).map((k) => `${k}=`).join("\n") });

  const save = async (d: Draft) => {
    const envPairs = d.env
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => [l.slice(0, l.indexOf("=") < 0 ? l.length : l.indexOf("=")).trim(), l.includes("=") ? l.slice(l.indexOf("=") + 1).trim() : ""] as const);
    const old = servers.find((s) => s.id === d.id);
    const id = d.id ?? (() => {
      let base = slug(d.name);
      let n = 2;
      const taken = new Set(servers.map((s) => s.id));
      const first = base;
      while (taken.has(base)) base = `${first}-${n++}`;
      return base;
    })();
    const server: McpServer = {
      id,
      name: d.name.trim(),
      command: d.command.trim(),
      args: splitArgs(d.args),
      envKeys: envPairs.map(([k]) => k),
      enabled: old?.enabled ?? true,
      toolModes: old?.toolModes ?? {},
      tools: old?.tools ?? [],
    };
    if (server.args.some((a) => /^\[.+\]$/.test(a))) {
      setError(t("Replace the [brackets] in the arguments first, for example with a folder path."));
      return;
    }
    if (await run("save", () => backend.mcpSaveServer(server, Object.fromEntries(envPairs)))) {
      setDraft(null);
      await run(`tools-${id}`, () => backend.mcpTools(id));
    }
  };

  return (
    <section className="connections">
      <h2 className="section-h">{t("Tools your floors can use")}</h2>

      {servers.map((s) => (
        <div className="conn" key={s.id}>
          <div className="conn-head">
            <strong>{s.name}</strong>
            <code className="small">
              {s.command} {joinArgs(s.args)}
            </code>
            <span className="spacer" />
            <label className="small">
              <input type="checkbox" checked={s.enabled} onChange={(e) => void run(`on-${s.id}`, () => backend.mcpSaveServer({ ...s, enabled: e.target.checked }, {}))} /> {t("On")}
            </label>
            <button className="btn btn-small" disabled={!!busy} onClick={() => void run(`tools-${s.id}`, () => backend.mcpTools(s.id))}>
              {busy === `tools-${s.id}` ? t("Starting…") : s.tools.length ? t("Reload tools") : t("Load tools")}
            </button>
            <button className="btn btn-ghost btn-small" onClick={() => setDraft({ id: s.id, name: s.name, command: s.command, args: joinArgs(s.args), env: s.envKeys.map((k) => `${k}=`).join("\n") })}>
              {t("Edit")}
            </button>
            <button
              className="btn btn-ghost btn-small"
              onClick={() => {
                void confirmAction({ title: t("Remove “{name}”?", { name: s.name }), body: t("Remove the connection “{name}”? Its saved secrets are removed from the vault.", { name: s.name }), confirm: t("Remove"), tone: "danger" }).then(
                  (ok) => ok && run(`rm-${s.id}`, () => backend.mcpRemoveServer(s.id)),
                );
              }}
            >
              {t("Remove")}
            </button>
          </div>
          {s.tools.length > 0 ? (
            <table className="usage-table conn-tools">
              <tbody>
                {s.tools.map((tool) => (
                  <tr key={tool.name}>
                    <td>
                      <code>{tool.name}</code>
                      {tool.readOnly && <span className="badge">{t("reads only")}</span>}
                      <div className="small muted">{tool.description.slice(0, 160)}</div>
                    </td>
                    <td className="conn-mode">
                      <select value={modeOf(s, tool.name)} onChange={(e) => void run(`mode-${s.id}`, () => backend.mcpSetMode(s.id, tool.name, e.target.value as ToolMode))} aria-label={t("When a floor wants {tool}", { tool: tool.name })}>
                        {(["auto", "ask", "off"] as ToolMode[]).map((m) => (
                          <option key={m} value={m}>
                            {t(MODE_LABEL[m])}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="small muted">{t("No tools loaded yet.")}</p>
          )}
        </div>
      ))}

      {draft ? (
        <div className="conn-form">
          <div className="money-grid">
            <label className="field">
              <span className="small">{t("Name")}</span>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </label>
            <label className="field">
              <span className="small">{t("Command")}</span>
              <input value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} placeholder="npx" />
            </label>
            <label className="field span2">
              <span className="small">{t("Arguments")}</span>
              <input value={draft.args} onChange={(e) => setDraft({ ...draft, args: e.target.value })} placeholder="-y @modelcontextprotocol/server-memory" />
            </label>
            <label className="field span2">
              <span className="small">{t("Secrets, one NAME=value per line (kept in the system vault; leave the value empty to keep the saved one)")}</span>
              <textarea rows={2} value={draft.env} onChange={(e) => setDraft({ ...draft, env: e.target.value })} spellCheck={false} />
            </label>
          </div>
          <div className="week-bar">
            <button className="btn btn-primary btn-small" disabled={!!busy || !draft.name.trim() || !draft.command.trim()} onClick={() => void save(draft)}>
              {busy ? t("Starting…") : t("Save and load tools")}
            </button>
            <button className="btn btn-ghost btn-small" onClick={() => setDraft(null)}>
              {t("Cancel")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <h3 className="small conn-sub">{t("Free tools to start with")}</h3>
          <div className="conn-presets">
            {TOOL_PRESETS.map((p) => (
              <button key={p.id} className="card conn-preset" onClick={() => fromPreset(p)}>
                <strong>{t(p.name)}</strong>
                <span className="small muted">{t(p.description)}</span>
                <span className="small muted">{t("Needs {tool}, free", { tool: p.requires })}</span>
              </button>
            ))}
            <button className="card conn-preset" onClick={() => setDraft({ ...EMPTY })}>
              <strong>{t("Another MCP server")}</strong>
              <span className="small muted">{t("Any server that runs on this computer over stdio.")}</span>
            </button>
          </div>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}

/** Nexart HQ as an MCP server, for Claude Desktop and other AI apps. */
function ServeMcp() {
  const [st, setSt] = useState<McpServerStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    backend.mcpServerStatus().then(setSt, () => setSt(null));
  }, []);
  if (!st) return null;
  const act = async (f: () => Promise<McpServerStatus>) => {
    setError(null);
    try {
      setSt(await f());
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <div className="conn-serve">
      <h2 className="section-h">{t("Use your company from other AI apps")}</h2>
      <label className="switch">
        <input type="checkbox" checked={st.on} onChange={(e) => void act(() => backend.mcpServerSet(e.target.checked))} />
        <span>
          <strong>{t("Let AI apps read the company and add drafts")}</strong>
          <span className="muted small">{t("They can read the brief, floors, files, money summary and log, and put drafts on the Approvals desk. They can never approve, send, publish or delete. The company must be open or remembered on this computer.")}</span>
        </span>
      </label>
      {st.on && (
        <>
          <div className="week-bar">
            {st.claudePath && (
              <button className="btn btn-small" onClick={() => void act(() => backend.mcpClaudeAdd())}>
                {st.claudeHasIt ? t("Update it in Claude Desktop") : t("Add it to Claude Desktop")}
              </button>
            )}
            <button
              className="btn btn-ghost btn-small"
              onClick={() => {
                void navigator.clipboard.writeText(st.snippet).then(() => setCopied(true));
              }}
            >
              {copied ? t("Copied") : t("Copy the settings for another app")}
            </button>
            {st.claudeHasIt && <span className="small ok">{t("● In Claude Desktop. Restart it to see Nexart HQ.")}</span>}
          </div>
          <pre className="conn-snippet small">{st.snippet}</pre>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
