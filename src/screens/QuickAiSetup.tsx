import { useRef, useState } from "react";
import { useFocusTrap } from "../ui/kit";
import { backend } from "../backend";
import { providerInfo, sortModels, type ModelInfo, type ProviderId } from "../domain/providers";
import { t } from "../i18n";
import { useStore } from "../store";
import { openLink } from "../ui/links";

// STRATEGY §2.1: a free AI key in about two minutes. Three providers with a
// free option, three steps each, a test, and a free model picked for you.

interface Choice {
  id: ProviderId;
  free: string;
  steps: string[];
  /** Preferred model ids, best first, matched against the live list. */
  prefer: RegExp[];
}

export const CHOICES: Choice[] = [
  {
    id: "openrouter",
    free: "Free models, no card needed. About 50 requests a day.",
    steps: ["Sign in with Google or GitHub.", "Press “Create API key”, give it any name.", "Copy the key and come back here."],
    prefer: [/^openrouter\/free$/, /:free$/],
  },
  {
    id: "gemini",
    free: "A free tier with a Google account. Google may use free-tier requests to improve its products.",
    steps: ["Sign in with your Google account.", "Press “Create API key”.", "Copy the key and come back here."],
    prefer: [/flash-lite/, /flash/],
  },
  {
    id: "groq",
    free: "A free tier with daily limits. Very fast.",
    steps: ["Sign up with Google or GitHub.", "Press “Create API Key”.", "Copy the key and come back here."],
    prefer: [/llama-3\.3-70b/, /llama/, /qwen/],
  },
];

function pickModel(choice: Choice, list: ModelInfo[]): string | null {
  const suggested = providerInfo(choice.id).suggestedModel;
  if (suggested) return suggested;
  const sorted = sortModels(list);
  for (const re of choice.prefer) {
    const hit = sorted.find((m) => re.test(m.id));
    if (hit) return hit.id;
  }
  return sorted[0]?.id ?? null;
}

type Phase = { kind: "pick" } | { kind: "key"; choice: Choice } | { kind: "working"; choice: Choice; what: string } | { kind: "done"; choice: Choice; model: string } | { kind: "error"; choice: Choice; error: string };

export function QuickAiSetup() {
  const box = useRef<HTMLElement>(null);
  useFocusTrap(box);
  const { setAi, saveAi, openAiSetup } = useStore();
  const [phase, setPhase] = useState<Phase>({ kind: "pick" });
  const [key, setKey] = useState("");
  const close = () => openAiSetup(false);

  const paste = async () => {
    try {
      setKey((await navigator.clipboard.readText()).trim());
    } catch {
      /* clipboard blocked: the person pastes by hand */
    }
  };

  const connect = async (choice: Choice) => {
    const info = providerInfo(choice.id);
    try {
      setPhase({ kind: "working", choice, what: t("Saving the key in the system vault…") });
      setAi(await backend.aiSetKey(choice.id, key.trim()));
      setPhase({ kind: "working", choice, what: t("Finding a free model…") });
      const model = pickModel(choice, await backend.aiModels(choice.id));
      if (!model) throw new Error(t("{provider} returned no chat models.", { provider: info.name }));
      setPhase({ kind: "working", choice, what: t("Testing the connection…") });
      await backend.aiChat({ provider: choice.id, model, system: "You check a connection. Reply with exactly: Connected.", messages: [{ role: "user", content: "Are you there?" }] }, undefined, undefined, true);
      await saveAi({ provider: choice.id, model });
      setKey("");
      setPhase({ kind: "done", choice, model });
    } catch (e) {
      setPhase({ kind: "error", choice, error: t(e instanceof Error ? e.message : String(e)) });
    }
  };

  return (
    <div className="modal-back" role="presentation" onClick={close}>
      <section ref={box} className="modal card quick-ai" role="dialog" aria-modal="true" aria-labelledby="quick-ai-title" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2 id="quick-ai-title" className="title">{t("Get a free AI key in 2 minutes")}</h2>
          <button className="btn btn-ghost btn-small" onClick={close} aria-label={t("Close")}>
            ✕
          </button>
        </header>

        {phase.kind === "pick" && (
          <>
            <p className="muted small">{t("Your agents write with the AI provider you connect. These three have a free option. The key stays in your system vault.")}</p>
            <div className="quick-ai-choices">
              {CHOICES.map((c) => (
                <button key={c.id} className="card quick-ai-choice" onClick={() => setPhase({ kind: "key", choice: c })}>
                  <strong>{providerInfo(c.id).name}</strong>
                  <span className="cost cost-free-models">{t("Free")}</span>
                  <span className="muted small">{t(c.free)}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {(phase.kind === "key" || phase.kind === "error" || phase.kind === "working") && (
          <>
            <ol className="quick-ai-steps">
              <li>
                <button className="btn btn-primary btn-small" onClick={() => openLink(providerInfo(phase.choice.id).keyUrl ?? "")}>
                  {t("Open the {provider} key page", { provider: providerInfo(phase.choice.id).name })}
                </button>
              </li>
              {phase.choice.steps.map((s) => (
                <li key={s}>{t(s)}</li>
              ))}
            </ol>
            <div className="quick-ai-key">
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={t(providerInfo(phase.choice.id).keyHint)}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                aria-label={t("API key")}
              />
              <button className="btn btn-small" onClick={() => void paste()}>
                {t("Paste")}
              </button>
              <button className="btn btn-primary btn-small" disabled={key.trim().length < 10 || phase.kind === "working"} onClick={() => void connect(phase.choice)}>
                {t("Connect and test")}
              </button>
            </div>
            {phase.kind === "working" && <p className="small">{phase.what}</p>}
            {phase.kind === "error" && <p className="small error">{phase.error}</p>}
            <button className="link small" onClick={() => setPhase({ kind: "pick" })}>
              {t("Choose another provider")}
            </button>
          </>
        )}

        {phase.kind === "done" && (
          <>
            <p>{t("Connected. Your agents now use {provider} · {model}.", { provider: providerInfo(phase.choice.id).name, model: phase.model })}</p>
            <p className="muted small">{t("You can change the model or add other providers in Settings at any time.")}</p>
            <div className="update-actions">
              <button className="btn btn-primary" onClick={close}>
                {t("Done")}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
