import { useEffect, useMemo, useRef, useState } from "react";
import { backend, type ChatMessage, type ChatReply } from "../backend";
import { parseToolCall, resultMessage, toolIndex, usableTools, type McpServer } from "../domain/tools";
import { draftKind, spec } from "../domain/departments";
import { BOARD_MEMO_PROMPT, REVIEW_BY_DEFAULT, REVIEW_PROMPT, boardViewPrompt, contextList, draftTitle, estimateTokens, handoffNote, matchSkill, reviewOk, routeAll, systemPrompt, templateDraft } from "../domain/prompts";
import { PROVIDERS, allowedUnderFreeOnly, providerInfo, type ProviderId } from "../domain/providers";
import type { CatalogSkill, DepartmentId } from "../domain/types";
import { floors, skillsFor, useStore } from "../store";
import { clearJob, loadJob, saveJob, spent, type Job, type SavedJob, type Step } from "../domain/job";
import { VoiceButton } from "./Voice";
import { CompareModels } from "./Compare";
import { COMBINE_PROMPT, fallbackSplit, parseSplit, partRequest, planMarkdown, splitPrompt } from "../domain/split";
import { Markdown } from "../ui/Markdown";
import { Alert, Overlay, Pill, Tabs, confirmAction, useFocusTrap } from "../design/kit";
import { t, locale } from "../i18n";

// Known messages are translated; others (from providers or the system) are shown as they come.
const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));

const MAX_TOOL_ROUNDS = 3;
/** Above this many tokens the owner confirms before sending (PRD K: estimate first). */
const LARGE_JOB = 8000;
/** About what one answer costs, for the estimate. */
const ANSWER_TOKENS = 700;

/** Per-request token limits the owner can pick (PRD K2). */
const CAPS = [5000, 10000, 20000, 50000];

type Route = { kind: "ai"; provider: ProviderId; model: string } | { kind: "template"; why: string };

/**
 * "Ask your company": one request, prepared by the right floor (or a short
 * chain of floors with handoffs), approved by the owner.
 */
export function AskPanel() {
  const { snapshot, ai, ask, openAsk, addDraft, go, stopAi, setBlocked, apply } = useStore();
  const open = useMemo(() => floors(snapshot).filter((f) => f.id !== "board" && !f.paused), [snapshot]);
  const [text, setText] = useState(ask?.text ?? "");
  const [chosen, setChosen] = useState<DepartmentId | "auto">(ask?.departmentId ?? "auto");
  const [mode, setMode] = useState<"work" | "board">("work");
  const [busy, setBusy] = useState<DepartmentId | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CatalogSkill[]>([]);
  const [servers, setServers] = useState<McpServer[]>([]);
  const [reviewChoice, setReviewChoice] = useState<boolean | null>(null);
  const [split, setSplit] = useState(false);
  const [cap, setCap] = useState<number | null>(null);
  const company = snapshot?.state.profile.name ?? "";
  // PRD D4: a request left unfinished (or not yet kept) when the app closed.
  const [saved, setSaved] = useState<SavedJob | null>(() => (company ? loadJob(company) : null));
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
  const routed: DepartmentId[] = chosen === "auto" ? routeAll(text, ids) : [chosen];
  // A board meeting hears up to three floors, the CEO last, then the CEO writes the memo.
  const views = [...new Set([...routed.filter((d) => d !== "ceo"), ...(["finance", "sales"] as DepartmentId[]).filter((d) => ids.includes(d))])].slice(0, 2);
  const plan: DepartmentId[] = mode === "board" ? [...views, ...(ids.includes("ceo") ? (["ceo"] as DepartmentId[]) : [])] : routed;
  const first = open.find((f) => f.id === plan[0]) ?? open[0];
  const skillHint = first ? matchSkill(text, skillsFor(snapshot, first.id)) : null;
  // PRD S2: a skill from the catalog that would help and is not learned yet.
  const installed = new Set((snapshot?.state.skills ?? []).map((k) => k.id));
  const missingSkill = first && !skillHint && text.trim().length > 12 ? matchSkill(text, catalog.filter((c) => c.department === first.id && !installed.has(c.id))) : null;
  const review = reviewChoice ?? (mode === "work" && plan.some((d) => REVIEW_BY_DEFAULT.includes(d)));

  if (!snapshot || !first) return null;
  const close = () => openAsk(null);

  const provider = ai?.provider ? providerInfo(ai.provider) : null;
  const ready = !!(provider && ai?.model && ai.keys[provider.id]) && !ai?.stopped;
  const isFree = ready && allowedUnderFreeOnly(provider!.id, { id: ai!.model!, name: "", free: ai!.model!.endsWith(":free"), contextLength: null });

  /** PRD A6: the floor's own AI, the company's, or a template. */
  const routeFor = (id: DepartmentId): Route => {
    const own = open.find((f) => f.id === id)?.ai;
    if (own && "mode" in own) return { kind: "template", why: t("This floor keeps its work on this computer.") };
    if (ai?.stopped) return { kind: "template", why: t("AI work is stopped.") };
    if (own && "provider" in own && ai?.keys[own.provider as ProviderId]) return { kind: "ai", provider: own.provider as ProviderId, model: own.model };
    if (ready) return { kind: "ai", provider: provider!.id, model: ai!.model! };
    return { kind: "template", why: t("No AI connected.") };
  };
  const anyAi = plan.some((d) => routeFor(d).kind === "ai");
  // PRD D2: the CEO splits the request between floors and sums it up.
  const canSplit = mode === "work" && ids.includes("ceo") && routeFor("ceo").kind === "ai" && ids.length > 2;
  const splitting = canSplit && split;

  const extrasFor = (id: DepartmentId, handoff: string | null) => ({
    skills: skillsFor(snapshot, id),
    memory: snapshot.memory?.[id] ?? [],
    handoff,
    tools: toolIndex(usableTools(servers)),
  });
  const context = first ? contextList(snapshot.brief, first, { ...extrasFor(first.id, null), active: skillHint ? { title: skillHint.title, body: "x".repeat(catalog.find((c) => c.id === skillHint.id)?.bytes ?? 0) } : null }, text) : [];
  const contextTokens = context.reduce((n, c) => n + c.tokens, 0);
  const estimate = splitting
    ? (Math.min(ids.length - 1, 4) + 2) * (contextTokens + ANSWER_TOKENS) * (review ? 1.5 : 1)
    : plan.filter((d) => routeFor(d).kind === "ai").length * (contextTokens + ANSWER_TOKENS) * (review ? 2 : 1) + (mode === "board" ? contextTokens + ANSWER_TOKENS : 0);

  const send = async (fresh = false, resume?: SavedJob) => {
    const req = resume?.text ?? text;
    if (!req.trim()) return;
    const m = resume?.mode ?? mode;
    const doSplit = resume ? resume.split : splitting;
    const doReview = resume ? resume.review : review;
    const limit = resume ? resume.cap : cap;
    if (!resume && estimate > LARGE_JOB && !(await confirmAction({ title: t("This is a large job"), body: t("It will send about {n} tokens. Go ahead?", { n: estimate.toLocaleString(locale()) }), confirm: t("Prepare it") }))) return;
    setError(null);
    setSaved(null);
    const done: Step[] = resume ? [...resume.done] : [];
    setSteps([...done]);
    const jobs: Job[] = resume
      ? [...resume.jobs]
      : doSplit
        ? [{ dept: "ceo", role: "plan" }]
        : plan.map((d, i) => ({ dept: d, role: m === "board" ? (d === "ceo" && i > 0 ? "memo" : "view") : "work" }));
    const record = (finished: boolean) => saveJob(company, { v: 1, text: req, mode: m, split: doSplit, review: doReview, cap: limit, jobs, done, finished, at: Date.now() });
    record(false);
    const workers = ids.filter((d) => d !== "ceo");
    const lastWork = [...done].reverse().find((d) => d.role === "work");
    let previous: { id: DepartmentId; name: string; text: string } | null = lastWork ? { id: lastWork.dept, name: spec(lastWork.dept).name, text: lastWork.text } : null;
    let used = spent(done);
    const ask = async (route: Extract<Route, { kind: "ai" }>, id: DepartmentId, system: string, messages: ChatMessage[], baseline?: number) => {
      // PRD K2: the request stops at the owner's limit; it can be resumed with a higher one.
      if (limit && used >= limit) throw Object.assign(new Error(t("This request reached its limit of {n} tokens.", { n: limit.toLocaleString(locale()) })), { capped: true });
      const reply = await backend.aiChat({ provider: route.provider, model: route.model, system, messages }, id, baseline, fresh);
      if (!reply.cached) used += (reply.inputTokens ?? 0) + (reply.outputTokens ?? 0);
      return reply;
    };
    let halted = false;
    for (let i = done.length; i < jobs.length; i++) {
      const { dept: id, role, part } = jobs[i];
      const floor = open.find((f) => f.id === id);
      if (!floor) {
        // Paused or closed since the request started: its part is left out.
        jobs.splice(i, 1);
        i--;
        continue;
      }
      setBusy(id);
      useStore.setState({ working: id });
      if (previous && role !== "summary") useStore.setState({ handoff: { from: previous.id, to: id, at: Date.now() } });
      const skills = skillsFor(snapshot, id);
      const subject = part ?? req;
      const match = role === "work" || role === "view" ? matchSkill(subject, skills) : null;
      useStore.setState({ workingOn: role === "plan" ? t("Splitting the request between the floors") : role === "summary" ? t("Summing up the parts") : match ? `${match.title} · ${subject.trim()}` : subject.trim() });
      const route = routeFor(id);
      const step: Step = { dept: id, skill: match?.title ?? null, skillId: match?.id ?? null, reply: null, text: "", used: [], waiting: null, review: null, role, fallback: null };
      const parts = done.filter((d) => d.role === "work" || d.role === "view");
      const request =
        role === "memo"
          ? `${BOARD_MEMO_PROMPT}\n\nQuestion: ${req.trim()}\n\n${parts.map((d) => `--- ${spec(d.dept).name} ---\n${d.text}`).join("\n\n")}`
          : role === "summary"
            ? `${COMBINE_PROMPT}\n\nRequest: ${req.trim()}\n\n${parts.map((d) => `--- ${spec(d.dept).name} ---\n${d.text}`).join("\n\n")}`
            : role === "plan"
              ? `${splitPrompt(open.filter((f) => f.id !== "ceo").map((f) => ({ id: f.id, name: f.name, mission: spec(f.id).mission })))}\n\nThe owner's request: ${req.trim()}`
              : role === "view"
                ? `${boardViewPrompt(floor.name)}\n\nQuestion: ${req.trim()}`
                : part
                  ? partRequest(part, req)
                  : req.trim();
      try {
        if (route.kind === "template") throw Object.assign(new Error(route.why), { template: true });
        const body = match ? await backend.skillRead(match.id).catch(() => null) : null;
        const handoff = previous && m === "work" && !doSplit ? handoffNote(previous.name, previous.text) : null;
        const refs = usableTools(servers);
        const system = systemPrompt(snapshot.brief, floor, { ...extrasFor(id, handoff), active: match && body ? { title: match.title, body } : null, tools: toolIndex(refs) });
        // Without the saver: every skill in full and the whole previous answer.
        const allSkills = skills.reduce((n, k) => n + (catalog.find((c) => c.id === k.id)?.bytes ?? 0), 0);
        const baseline = estimateTokens(systemPrompt(snapshot.brief, floor, { handoff: previous?.text ?? null })) + Math.ceil(allSkills / 4) + estimateTokens(request);
        const messages: ChatMessage[] = [{ role: "user", content: request }];
        let reply = await ask(route, id, system, messages, baseline);
        // The floor may ask for a connected tool: reads run, anything else waits for the owner.
        for (let round = 0; round < MAX_TOOL_ROUNDS && role === "work"; round++) {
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
                reason: t("{floor} wants to use it for: \"{text}\"", { floor: t(floor.name), text: subject.trim().slice(0, 140) }),
                affects: t("Whatever {tool} changes. Check the details below.", { tool: label }),
                content: JSON.stringify(call.args, null, 2),
                canUndo: false,
                action: { server: call.server, tool: call.tool, args: call.args },
                kind: `tool:${call.server}:${call.tool}`,
              });
              step.waiting = label;
              reply = { ...reply, text: t("This needs a tool that changes things: **{tool}**. It is on the Approvals desk; approve it there to run it.", { tool: label }) };
              break;
            } else {
              try {
                const result = await backend.mcpCall(call.server, call.tool, call.args, id);
                messages.push({ role: "user", content: resultMessage(call, result) });
                step.used.push(label);
              } catch (e) {
                messages.push({ role: "user", content: `TOOL ERROR: ${e instanceof Error ? e.message : String(e)}. Answer without it.` });
              }
            }
          }
          reply = await ask(route, id, system, [...messages], baseline);
        }
        step.reply = reply;
        step.text = reply.text;
        setBlocked(id, null);
        // PRD D7: a reviewer reads important work before the owner does.
        if (doReview && role === "work" && !step.waiting) {
          setSteps([...done, step]);
          const check = await ask(route, id, REVIEW_PROMPT, [{ role: "user", content: `Request: ${subject.trim()}\n\n--- DRAFT ---\n${reply.text}` }]).catch(() => null);
          step.review = check ? check.text.trim() : null;
        }
      } catch (e) {
        const why = message(e);
        if (useStore.getState().ai?.stopped || /^Stopped/.test(why) || (e as { capped?: boolean }).capped) {
          setError(why);
          halted = true;
          break;
        }
        // PRD A7: the provider failed, so the floor makes a template and says so.
        const isTemplate = (e as { template?: boolean }).template === true;
        if (!isTemplate) setBlocked(id, why);
        step.fallback = why;
        step.text = role === "plan" ? "" : templateDraft({ name: floor.name, lead: floor.lead, results: spec(id).results }, subject);
      }
      if (role === "plan") {
        // The CEO's plan becomes the next calls: one per part, then the summary.
        const routed = routeAll(req, workers);
        const planned = parseSplit(step.text, workers) ?? fallbackSplit(req, routed.length ? routed : workers.slice(0, 1));
        step.text = planMarkdown(planned, (d) => t(spec(d).name));
        jobs.push(...planned.map((p): Job => ({ dept: p.floor, role: "work", part: p.part })), { dept: "ceo", role: "summary" });
      }
      done.push(step);
      setSteps([...done]);
      record(false);
      if (role !== "plan" && role !== "summary") previous = { id, name: floor.name, text: step.text };
    }
    if (!halted) record(true);
    setBusy(null);
    useStore.setState({ working: null, workingOn: null });
    // The calls were logged by the core; refresh so the floor logs show them.
    const latest = await backend.load().catch(() => null);
    if (latest) useStore.setState({ snapshot: latest });
  };

  const resume = (job: SavedJob) => {
    setText(job.text);
    setMode(job.mode);
    setSplit(job.split);
    setCap(job.cap);
    setReviewChoice(job.review);
    if (job.finished) {
      setSaved(null);
      setSteps(job.done);
    } else void send(false, job);
  };

  const discard = () => {
    clearJob(company);
    close();
  };

  const keep = async () => {
    const keepers = mode === "board" ? steps.filter((s) => s.role === "memo") : steps.filter((s) => !s.waiting && s.role !== "plan");
    for (const s of keepers) {
      const note = s.review == null ? "" : reviewOk(s.review) ? ` · ${t("second opinion: nothing to fix")}` : ` · ${t("second opinion: {points}", { points: s.review.replace(/\s+/g, " ").slice(0, 300) })}`;
      await addDraft({
        departmentId: s.role === "memo" ? "board" : s.dept,
        title: s.role === "memo" ? t("Board memo: {title}", { title: draftTitle(text, "") }) : s.role === "summary" ? t("CEO summary: {title}", { title: draftTitle(text, "") }) : draftTitle(text, s.text),
        reason: t("You asked: \"{text}\"", { text: text.trim().slice(0, 140) }) + (s.skill ? ` · ${t("skill: {name}", { name: s.skill })}` : "") + note,
        affects: t("Only you, until you approve it and use it."),
        content: s.text,
        canUndo: true,
        source: s.reply ? { provider: providerInfo(s.reply.provider).name, model: s.reply.model, inputTokens: s.reply.inputTokens, outputTokens: s.reply.outputTokens } : null,
        kind: s.role === "memo" ? "doc:board:memo" : s.role === "summary" ? "doc:ceo:summary" : draftKind(s.dept, s.skillId),
      });
    }
    clearJob(company);
    close();
  };

  const keepCount = steps.filter((s) => !s.waiting && s.role !== "plan").length;
  const tokens = (r: ChatReply) =>
    r.cached ? t("saved copy, 0 tokens") : r.inputTokens != null && r.outputTokens != null ? t("{n} tokens", { n: (r.inputTokens + r.outputTokens).toLocaleString(locale()) }) : t("tokens not reported");

  return (
    <Overlay className="overlay-top" onDismiss={close}>
      <div ref={box} className="ask-panel modal" role="dialog" aria-modal="true" aria-label={t("Ask your company")} onMouseDown={(e) => e.stopPropagation()}>
        <header className="ask-head">
          <h2 className="title">{t("Ask your company")}</h2>
          <button className="btn btn-ghost btn-small" onClick={close}>
            {t("Close")}{" "}<kbd>Esc</kbd>
          </button>
        </header>

        {saved && !steps.length && !busy && (
          <Alert tone="info" title={saved.finished ? t("A request you did not keep") : t("Unfinished request")}>
            <p>
              “{saved.text.trim().slice(0, 160)}” ·{" "}
              {saved.finished ? t("{n} answers are ready.", { n: saved.done.length }) : t("{done} of {total} steps done.", { done: saved.done.length, total: Math.max(saved.jobs.length, saved.done.length + 1) })}
            </p>
            <div className="approval-actions">
              <button className="btn btn-primary btn-small" onClick={() => resume(saved)}>
                {saved.finished ? t("Show it") : t("Resume")}
              </button>
              <button
                className="btn btn-ghost btn-small"
                onClick={() => {
                  clearJob(company);
                  setSaved(null);
                }}
              >
                {t("Discard")}
              </button>
            </div>
          </Alert>
        )}

        <Tabs<"work" | "board">
          label={t("Kind of request")}
          value={mode}
          onChange={(m) => {
            setMode(m);
            setSteps([]);
          }}
          items={[
            { id: "work", label: t("Prepare work") },
            { id: "board", label: t("Board meeting") },
          ]}
        />

        <textarea
          ref={input}
          className="ask-input"
          rows={3}
          placeholder={mode === "board" ? t("Should we raise our prices by 10% in March?") : t("Prepare an offer for the hotel that wrote yesterday…")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send();
          }}
        />

        <div className="ask-meta">
          <VoiceButton onText={(words) => setText((old) => (old.trim() ? `${old.trimEnd()} ${words}` : words))} onError={setError} />
          {mode === "work" && (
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
          )}
          {mode === "work" && anyAi && (
            <label className="small check">
              <input type="checkbox" checked={review} onChange={(e) => setReviewChoice(e.target.checked)} /> {t("Second opinion")}
            </label>
          )}
          {canSplit && (
            <label className="small check" title={t("The CEO gives each floor its part, then sums up the answers")}>
              <input type="checkbox" checked={split} onChange={(e) => setSplit(e.target.checked)} /> {t("Let the CEO split it")}
            </label>
          )}
          {anyAi && (
            <label className="small">
              {t("Limit")}{" "}
              <select value={cap ?? ""} onChange={(e) => setCap(e.target.value ? Number(e.target.value) : null)}>
                <option value="">{t("No limit")}</option>
                {CAPS.map((c) => (
                  <option key={c} value={c}>
                    {t("{n} tokens", { n: c.toLocaleString(locale()) })}
                  </option>
                ))}
              </select>
            </label>
          )}
          {ready ? (
            <span className="small muted">
              {t("Uses {name}", { name: provider!.name })} · <code>{ai!.model}</code> {isFree && <Pill tone="success">{t("Free")}</Pill>}
            </span>
          ) : ai?.stopped ? (
            <span className="small">{t("AI work is stopped. Resume it from the top bar.")}</span>
          ) : (
            <span className="small">
              {t("No AI connected: floors make templates.")}{" "}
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
            <button className="btn btn-primary" disabled={!text.trim() || (mode === "board" && !anyAi)} onClick={() => void send()}>
              {anyAi ? t("Prepare it") : t("Make a template")}
            </button>
          )}
        </div>

        {text.trim() && !steps.length && (
          <p className="muted small ask-plan">
            {mode === "board" ? (
              <>{t("Views from {floors}, then one memo for you.", { floors: plan.map((d) => t(spec(d).name)).join(", ") })}</>
            ) : splitting ? (
              <>{t("The CEO splits it between {floors}, then sums it up.", { floors: ids.filter((d) => d !== "ceo").map((d) => t(spec(d).name)).join(", ") })}</>
            ) : plan.length > 1 ? (
              <>{t("Plan: {floors}. Each floor passes a short note to the next.", { floors: plan.map((d) => t(spec(d).name)).join(" → ") })}</>
            ) : (
              <>{t("Goes to {floor}.", { floor: t(spec(first.id).name) })}</>
            )}
            {skillHint && <> {t("Skill: {name}.", { name: skillHint.title })}</>}
            {anyAi && <> {t("About {n} tokens.", { n: estimate.toLocaleString(locale()) })}</>}
          </p>
        )}
        {missingSkill && !steps.length && (
          <p className="small ask-plan">
            {t("The skill “{name}” could help with this.", { name: missingSkill.title })}{" "}
            <button className="link" onClick={() => void apply(() => backend.skillInstall(missingSkill.id))}>
              {t("Learn it")}
            </button>
          </p>
        )}
        {busy && <p className="small ask-plan">{t("{lead} is working…", { lead: t(spec(busy).lead) })}</p>}
        {anyAi && !steps.length && !busy && (
          <details className="ask-context small">
            <summary>{t("What is sent ({n} items, about {tokens} tokens per floor)", { n: context.length, tokens: contextTokens.toLocaleString(locale()) })}</summary>
            <table className="table">
              <tbody>
                {context.map((c) => (
                  <tr key={c.what}>
                    <td>{t(c.what, c.vars)}</td>
                    <td className="muted">{t(c.why)}</td>
                    <td className="num">{c.tokens.toLocaleString(locale())}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted">
              {t("Sent to {name}. Nothing is published or sent anywhere else.", { name: provider?.name ?? "AI" })}
              {usableTools(servers).length > 0 && <> {t("Results of tools the floor uses are sent too.")}</>}
            </p>
          </details>
        )}

        {error && <Alert tone="error">{error}</Alert>}

        {steps.map((s, i) => (
          <div className="ask-reply" key={i}>
            {(steps.length > 1 || s.role !== "work") && (
              <h3 className="ask-step">{s.role === "memo" ? t("Memo for the Board") : s.role === "plan" ? t("The CEO's plan") : s.role === "summary" ? t("CEO summary") : t(spec(s.dept).name)}</h3>
            )}
            {s.fallback && (
              <Alert tone="warning" title={t("Template made on this computer")}>
                {s.fallback}
              </Alert>
            )}
            <Markdown className="approval-content" text={s.text} />
            {s.review != null && (
              <Alert tone={reviewOk(s.review) ? "success" : "warning"} title={t("Second opinion")}>
                {reviewOk(s.review) ? t("Nothing to fix.") : <Markdown text={s.review} />}
              </Alert>
            )}
            <p className="muted small">
              {s.reply ? (
                <>
                  {s.skill ? t("Prepared by {lead} with the skill “{skill}”", { lead: t(spec(s.dept).lead), skill: s.skill }) : t("Prepared by {lead}", { lead: t(spec(s.dept).lead) })} · {providerInfo(s.reply.provider).name} · {s.reply.model} · {tokens(s.reply)}
                  {s.reply.cached ? ` · ${t("nothing left this computer")}` : ` · ${t("the request left this computer")}`}
                </>
              ) : (
                t("Prepared from a template · no AI · nothing left this computer")
              )}
              {s.used.length > 0 && <> · {t("used {tools}", { tools: s.used.join(", ") })}</>}
            </p>
          </div>
        ))}
        {steps.length === 1 && steps[0].role === "work" && steps[0].reply && !steps[0].waiting && !busy && (
          <CompareModels
            first={steps[0]}
            providers={PROVIDERS.filter((p) => ai?.keys[p.id])}
            run={async (route) => {
              const s0 = steps[0];
              const floor = open.find((f) => f.id === s0.dept)!;
              const body = s0.skillId ? await backend.skillRead(s0.skillId).catch(() => null) : null;
              const system = systemPrompt(snapshot.brief, floor, { ...extrasFor(s0.dept, null), active: s0.skill && body ? { title: s0.skill, body } : null, tools: "" });
              const reply = await backend.aiChat({ provider: route.provider, model: route.model, system, messages: [{ role: "user", content: text.trim() }] }, s0.dept);
              return { ...s0, reply, text: reply.text, review: null, used: [], fallback: null };
            }}
            onKeep={(chosen) => setSteps([chosen])}
          />
        )}
        {steps.length > 0 && !busy && (
          <div className="approval-actions">
            <button className="btn btn-primary" onClick={() => void keep()}>
              {mode === "board" ? t("Put the memo on the Approvals desk") : keepCount > 1 ? t("Put all {n} on the Approvals desk", { n: keepCount }) : t("Put it on the Approvals desk")}
            </button>
            {anyAi && (
              <button className="btn" onClick={() => void send(true)} title={t("Ask the provider again instead of using the saved copy")}>
                {t("Try again")}
              </button>
            )}
            <button className="btn btn-ghost" onClick={discard}>
              {t("Discard")}
            </button>
          </div>
        )}
      </div>
    </Overlay>
  );
}
