import { useEffect, useMemo, useRef, useState } from "react";
import { backend, type ChatReply } from "../backend";
import { DEPARTMENTS } from "../domain/departments";
import { draftTitle, routeRequest, systemPrompt } from "../domain/prompts";
import { allowedUnderFreeOnly, providerInfo } from "../domain/providers";
import type { DepartmentId } from "../domain/types";
import { floors, useStore } from "../store";
import { Markdown } from "../ui/Markdown";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** "Ask your company": one request, prepared by the right floor, approved by the owner. */
export function AskPanel() {
  const { snapshot, ai, ask, openAsk, addDraft, go } = useStore();
  const open = useMemo(() => floors(snapshot).filter((f) => f.id !== "board"), [snapshot]);
  const [text, setText] = useState(ask?.text ?? "");
  const [chosen, setChosen] = useState<DepartmentId | null>(ask?.departmentId ?? null);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<ChatReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Until the user picks a floor, follow the words they type (no AI needed).
  const dept = chosen ?? routeRequest(text, open.map((f) => f.id));
  const floor = open.find((f) => f.id === dept) ?? open[0];

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && openAsk(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openAsk]);

  if (!snapshot || !floor) return null;
  const close = () => openAsk(null);

  const provider = ai?.provider ? providerInfo(ai.provider) : null;
  const ready = !!(provider && ai?.model && ai.keys[provider.id]);
  const isFree = ready && allowedUnderFreeOnly(provider!.id, { id: ai!.model!, name: "", free: ai!.model!.endsWith(":free"), contextLength: null });

  const send = async () => {
    if (!ready || !text.trim()) return;
    setBusy(true);
    setError(null);
    setReply(null);
    useStore.setState({ working: floor.id });
    try {
      setReply(
        await backend.aiChat(
          { provider: provider!.id, model: ai!.model!, system: systemPrompt(snapshot.brief, floor), messages: [{ role: "user", content: text.trim() }] },
          floor.id,
        ),
      );
      // The call was logged by the core; refresh so the floor's log shows it.
      useStore.setState({ snapshot: (await backend.load()) ?? snapshot });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      useStore.setState({ working: null });
    }
  };

  const keep = async () => {
    if (!reply) return;
    await addDraft({
      departmentId: floor.id,
      title: draftTitle(text, reply.text),
      reason: `You asked: "${text.trim().slice(0, 140)}"`,
      affects: "Only you, until you approve it and use it.",
      content: reply.text,
      canUndo: true,
      source: { provider: providerInfo(reply.provider).name, model: reply.model, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens },
    });
    close();
  };

  const tokens = reply && reply.inputTokens != null && reply.outputTokens != null ? `${(reply.inputTokens + reply.outputTokens).toLocaleString()} tokens` : "tokens not reported";

  return (
    <div className="palette-backdrop" onMouseDown={close}>
      <div className="ask-panel card" role="dialog" aria-label="Ask your company" onMouseDown={(e) => e.stopPropagation()}>
        <header className="ask-head">
          <h2 className="title">Ask your company</h2>
          <button className="btn btn-ghost btn-small" onClick={close}>
            Close <kbd>Esc</kbd>
          </button>
        </header>

        <textarea
          ref={input}
          className="ask-input"
          rows={3}
          placeholder="Prepare an offer for the hotel that wrote yesterday…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void send();
          }}
        />

        <div className="ask-meta">
          <label className="small">
            Floor{" "}
            <select value={floor.id} onChange={(e) => setChosen(e.target.value as DepartmentId)}>
              {open.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} · {f.lead}
                </option>
              ))}
            </select>
          </label>
          {ready ? (
            <span className="small muted">
              Uses {provider!.name} · <code>{ai!.model}</code> {isFree && <span className="free-badge">Free</span>}
            </span>
          ) : (
            <span className="small">
              No AI connected.{" "}
              <button
                className="link"
                onClick={() => {
                  close();
                  go("settings");
                }}
              >
                Connect a provider
              </button>
            </span>
          )}
          <button className="btn btn-primary" disabled={!ready || busy || !text.trim()} onClick={() => void send()}>
            {busy ? `${DEPARTMENTS[floor.id].lead} is working…` : "Prepare it"}
          </button>
        </div>
        {ready && !reply && !busy && (
          <p className="muted small ask-privacy">
            Sends the Company Brief, the {floor.name} charter and your request to {provider!.name}. Nothing is published or sent anywhere else.
          </p>
        )}

        {error && (
          <p className="panel-warn small" role="alert">
            {error}
          </p>
        )}

        {reply && (
          <div className="ask-reply">
            <Markdown className="approval-content" text={reply.text} />
            <p className="muted small">
              Prepared by {DEPARTMENTS[floor.id].lead} with {providerInfo(reply.provider).name} · {reply.model} · {tokens} · the request left this computer
            </p>
            <div className="approval-actions">
              <button className="btn btn-primary" onClick={() => void keep()}>
                Put it on the Approvals desk
              </button>
              <button className="btn" onClick={() => void send()} disabled={busy}>
                Try again
              </button>
              <button className="btn btn-ghost" onClick={close}>
                Discard
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
