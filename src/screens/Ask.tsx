import { useEffect, useMemo, useRef, useState } from "react";
import { backend, type ChatMessage, type ChatReply } from "../backend";
import { parseToolCall, resultMessage, toolIndex, usableTools, type McpServer } from "../domain/tools";
import { DEPARTMENTS } from "../domain/departments";
import { draftTitle, estimateTokens, handoffNote, matchSkill, routeAll, systemPrompt } from "../domain/prompts";
import { allowedUnderFreeOnly, providerInfo } from "../domain/providers";
import type { CatalogSkill, DepartmentId } from "../domain/types";
import { floors, skillsFor, useStore } from "../store";
import { Markdown } from "../ui/Markdown";
import { useFocusTrap } from "../ui/kit";
import { t, locale } from "../i18n";

// Known messages are translated; others (from providers or the system) are shown as they come.
const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

interface Step {
  dept: DepartmentId;
  skill: string | null;
  reply: ChatReply;
  /** Connected tools the floor used, in order. */
  used: string[];
  /** A tool call put on the Approvals desk instead of running. */
  waiting: string | null;
}

const MAX_TOOL_ROUNDS = 3;

/**
 * "Ask your company": one request, prepared by the right floor (or a short
 * chain of floors with handoffs), approved by the owner.
 */
export function AskPanel() {
  const { snapshot, ai, ask, openAsk, addDraft, go, stopAi } = useStore();
  const open = useMemo(() => floors(snapshot).filter((f) => f.id !== "board"), [snapshot]);
  const [text, setText] = useState(ask?.text ?? "");
  const [chosen, setChosen] = useState<DepartmentId | "auto">(ask?.departmentId ?? "auto");
  const [busy, setBusy] = useState<DepartmentId | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CatalogSkill[]>([]);
  const [servers, setServers] = useState<McpServer[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box);

  useEffect(() => {
    input.current?.focus();
    backend.skillsCatalog().then(setCatalog, () => setCatalog([]));
    backend.mcpServers().then(setServers, () => setServers([]));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && openAsk(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openAsk]);

  const ids = open.map((f) => f.id);
  // Until the user picks a floor, follow the words they type (no AI needed).
  const plan: DepartmentId[] = chosen === "auto" ? routeAll(text, ids) : [chosen];
  const first = open.find((f) => f.id === plan[0]) ?? open[0];
  const skillHint = first ? matchSkill(text, skillsFor(snapshot, first.id)) : null;

  if (!snapshot || !first) return null;
  const close = () => openAsk(null);

  const provider = ai?.provider ? providerInfo(ai.provider) : null;
  const ready = !!(provider && ai?.model && ai.keys[provider.id]) && !ai?.stopped;
  const isFree = ready && allowedUnderFreeOnly(provider!.id, { id: ai!.model!, name: "", free: ai!.model!.endsWith(":free"), contextLength: null });

  const send = async (fresh = false) => {
    if (!ready || !text.trim()) return;
    setError(null);
    setSteps([]);
    const done: Step[] = [];
    let previous: { name: string; text: string } | null = null;
    try {
      for (const id of plan) {
        const floor = open.find((f) => f.id === id);
        if (!floor) continue;
        setBusy(id);
        useStore.setState({ working: id });
        const skills = skillsFor(snapshot, id);
        const match = matchSkill(text, skills);
        const body = match ? await backend.skillRead(match.id).catch(() => null) : null;
        const handoff = previous ? handoffNote(previous.name, previous.text) : null;
        const refs = usableTools(servers);
        const system = systemPrompt(snapshot.brief, floor, { skills, active: match && body ? { title: match.title, body } : null, handoff, tools: toolIndex(refs) });
        // Without the saver: every skill in full and the whole previous answer.
        const allSkills = skills.reduce((n, k) => n + (catalog.find((c) => c.id === k.id)?.bytes ?? 0), 0);
        const baseline =
          estimateTokens(systemPrompt(snapshot.brief, floor, { handoff: previous?.text ?? null })) + Math.ceil(allSkills / 4) + estimateTokens(text);
        const messages: ChatMessage[] = [{ role: "user", content: text.trim() }];
        const used: string[] = [];
        let waiting: string | null = null;
        let reply = await backend.aiChat({ provider: provider!.id, model: ai!.model!, system, messages }, id, baseline, fresh);
        // The floor may ask for a connected tool: reads run, anything else waits for the owner.
        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
          const call = parseToolCall(reply.text);
          if (!call) break;
          messages.push({ role: "assistant", content: reply.text });
          if ("error" in call) {
            messages.push({ role: "user", content: `TOOL ERROR: ${call.error}` });
          } else {
            const ref = refs.find((r) => r.server.id === call.server && r.tool.name === call.tool);
            const label = ref ? `${ref.server.name} / ${call.tool}` : `${call.server}/${call.tool}`;
            if (!ref) {
              messages.push({ role: "user", content: `TOOL ERROR: there is no tool ${call.server}/${call.tool}. Answer without it.` });
            } else if (ref.mode === "ask") {
              await addDraft({
                departmentId: id,
                title: t("Use {tool}", { tool: label }).slice(0, 140),
                reason: t("{floor} wants to use it for: \"{text}\"", { floor: t(floor.name), text: text.trim().slice(0, 140) }),
                affects: t("Whatever {tool} changes. Check the details below.", { tool: label }),
                content: JSON.stringify(call.args, null, 2),
                canUndo: false,
                action: { server: call.server, tool: call.tool, args: call.args },
              });
              waiting = label;
              reply = { ...reply, text: t("This needs a tool that changes things: **{tool}**. It is on the Approvals desk; approve it there to run it.", { tool: label }) };
              break;
            } else {
              try {
                const result = await backend.mcpCall(call.server, call.tool, call.args, id);
                messages.push({ role: "user", content: resultMessage(call, result) });
                used.push(label);
              } catch (e) {
                messages.push({ role: "user", content: `TOOL ERROR: ${e instanceof Error ? e.message : String(e)}. Answer without it.` });
              }
            }
          }
          reply = await backend.aiChat({ provider: provider!.id, model: ai!.model!, system, messages: [...messages] }, id, baseline, fresh);
        }
        done.push({ dept: id, skill: match?.title ?? null, reply, used, waiting });
        setSteps([...done]);
        previous = { name: floor.name, text: reply.text };
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
      useStore.setState({ working: null });
      // The calls were logged by the core; refresh so the floor logs show them.
      const latest = await backend.load().catch(() => null);
      if (latest) useStore.setState({ snapshot: latest });
    }
  };

  const keep = async () => {
    for (const s of steps.filter((x) => !x.waiting)) {
      await addDraft({
        departmentId: s.dept,
        title: draftTitle(text, s.reply.text),
        reason: t("You asked: \"{text}\"", { text: text.trim().slice(0, 140) }) + (s.skill ? ` · ${t("skill: {name}", { name: s.skill })}` : ""),
        affects: t("Only you, until you approve it and use it."),
        content: s.reply.text,
        canUndo: true,
        source: { provider: providerInfo(s.reply.provider).name, model: s.reply.model, inputTokens: s.reply.inputTokens, outputTokens: s.reply.outputTokens },
      });
    }
    close();
  };

  const tokens = (r: ChatReply) =>
    r.cached ? t("saved copy, 0 tokens") : r.inputTokens != null && r.outputTokens != null ? t("{n} tokens", { n: (r.inputTokens + r.outputTokens).toLocaleString(locale()) }) : t("tokens not reported");

  return (
    <div className="palette-backdrop" onMouseDown={close}>
      <div ref={box} className="ask-panel card" role="dialog" aria-modal="true" aria-label={t("Ask your company")} onMouseDown={(e) => e.stopPropagation()}>
        <header className="ask-head">
          <h2 className="title">{t("Ask your company")}</h2>
          <button className="btn btn-ghost btn-small" onClick={close}>
            {t("Close")}{" "}<kbd>Esc</kbd>
          </button>
        </header>

        <textarea
          ref={input}
          className="ask-input"
          rows={3}
          placeholder={t("Prepare an offer for the hotel that wrote yesterday…")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send();
          }}
        />

        <div className="ask-meta">
          <label className="small">
            {t("Floor")}{" "}
            <select value={chosen} onChange={(e) => setChosen(e.target.value as DepartmentId | "auto")}>
              <option value="auto">{t("Choose for me")}</option>
              {open.map((f) => (
                <option key={f.id} value={f.id}>
                  {t(f.name)} · {t(f.lead)}
                </option>
              ))}
            </select>
          </label>
          {ready ? (
            <span className="small muted">
              {t("Uses {name}", { name: provider!.name })} · <code>{ai!.model}</code> {isFree && <span className="free-badge">{t("Free")}</span>}
            </span>
          ) : ai?.stopped ? (
            <span className="small">{t("AI work is stopped. Resume it from the top bar.")}</span>
          ) : (
            <span className="small">
              {t("No AI connected.")}{" "}
              <button
                className="link"
                onClick={() => {
                  close();
                  go("settings");
                }}
              >
                {t("Connect a provider")}
              </button>
            </span>
          )}
          {busy ? (
            <button className="btn btn-danger" onClick={() => void stopAi()} title={t("Stop all AI work (Ctrl+Shift+S)")}>
              {t("Stop")}
            </button>
          ) : (
            <button className="btn btn-primary" disabled={!ready || !text.trim()} onClick={() => void send()}>
              {t("Prepare it")}
            </button>
          )}
        </div>

        {text.trim() && !steps.length && (
          <p className="muted small ask-plan">
            {plan.length > 1 ? (
              <>
                {t("Plan: {floors}. Each floor passes a short note to the next.", { floors: plan.map((d) => t(DEPARTMENTS[d].name)).join(" → ") })}
              </>
            ) : (
              <>{t("Goes to {floor}.", { floor: t(DEPARTMENTS[first.id].name) })}</>
            )}
            {skillHint && <> {t("Skill: {name}.", { name: skillHint.title })}</>}
          </p>
        )}
        {busy && <p className="small ask-plan">{t("{lead} is working…", { lead: t(DEPARTMENTS[busy].lead) })}</p>}
        {ready && !steps.length && !busy && (
          <p className="muted small ask-privacy">
            {t("Sends the Company Brief, the floor charter, a one-line list of its skills (the full text of only the matching one) and your request to {name}. Nothing is published or sent anywhere else.", { name: provider!.name })}
            {usableTools(servers).length > 0 && <> {t("Connected tools are listed in one line each; results of tools the floor uses are sent too.")}</>}
          </p>
        )}

        {error && (
          <p className="panel-warn small" role="alert">
            {error}
          </p>
        )}

        {steps.map((s) => (
          <div className="ask-reply" key={s.dept}>
            {steps.length > 1 && <h3 className="ask-step">{t(DEPARTMENTS[s.dept].name)}</h3>}
            <Markdown className="approval-content" text={s.reply.text} />
            <p className="muted small">
              {s.skill ? t("Prepared by {lead} with the skill “{skill}”", { lead: t(DEPARTMENTS[s.dept].lead), skill: s.skill }) : t("Prepared by {lead}", { lead: t(DEPARTMENTS[s.dept].lead) })} · {providerInfo(s.reply.provider).name} · {s.reply.model} · {tokens(s.reply)}
              {s.reply.cached ? " · nothing left this computer" : " · the request left this computer"}
              {s.used.length > 0 && <> · {t("used {tools}", { tools: s.used.join(", ") })}</>}
            </p>
          </div>
        ))}
        {steps.length > 0 && !busy && (
          <div className="approval-actions">
            <button className="btn btn-primary" onClick={() => void keep()}>
              {steps.length > 1 ? t("Put all {n} on the Approvals desk", { n: steps.length }) : t("Put it on the Approvals desk")}
            </button>
            <button className="btn" onClick={() => void send(true)} title={t("Ask the provider again instead of using the saved copy")}>
              {t("Try again")}
            </button>
            <button className="btn btn-ghost" onClick={close}>
              {t("Discard")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
