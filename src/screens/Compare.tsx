// PRD A9: the same request on two models, side by side. The owner keeps the
// better answer; the other one is dropped. Both calls count in Usage.
import { useEffect, useState } from "react";
import { backend } from "../backend";
import type { Step } from "../domain/job";
import { providerInfo, type ProviderId, type ProviderInfo } from "../domain/providers";
import { Alert, Icon, Pill } from "../design/kit";
import { Markdown } from "../ui/Markdown";
import { locale, t } from "../i18n";

interface Props {
  first: Step;
  providers: ProviderInfo[];
  run(route: { provider: ProviderId; model: string }): Promise<Step>;
  onKeep(step: Step): void;
}

const tokensOf = (s: Step) => (s.reply?.cached ? 0 : (s.reply?.inputTokens ?? 0) + (s.reply?.outputTokens ?? 0));

export function CompareModels({ first, providers, run, onKeep }: Props) {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState<ProviderId | "">(providers[0]?.id ?? "");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<{ id: string; free: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [other, setOther] = useState<Step | null>(null);

  useEffect(() => {
    if (!open || !provider) return;
    let live = true;
    backend.aiModels(provider).then(
      (list) => live && setModels(list.map((m) => ({ id: m.id, free: m.free }))),
      () => live && setModels([]),
    );
    return () => {
      live = false;
    };
  }, [open, provider]);

  if (!providers.length) return null;
  if (!open)
    return (
      <button className="btn btn-ghost btn-small compare-open" onClick={() => setOpen(true)}>
        <Icon name="compare" size={14} /> {t("Compare with another model")}
      </button>
    );

  const go = async () => {
    if (!provider || !model.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setOther(await run({ provider, model: model.trim() }));
    } catch (e) {
      setError(t(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  };

  const column = (s: Step, label: string) => (
    <article className="compare-col">
      <header>
        <strong>{label}</strong>
        <span className="muted small">
          {s.reply ? `${providerInfo(s.reply.provider).name} · ${s.reply.model}` : ""}
          {s.reply && ` · ${t("{n} tokens", { n: tokensOf(s).toLocaleString(locale()) })}`}
        </span>
      </header>
      <Markdown className="approval-content" text={s.text} />
      <button className="btn btn-small" onClick={() => onKeep(s)}>
        {t("Keep this one")}
      </button>
    </article>
  );

  return (
    <section className="compare" aria-label={t("Compare two models")}>
      <div className="compare-pick">
        <label className="small">
          {t("Provider")}{" "}
          <select
            value={provider}
            onChange={(e) => {
              setProvider(e.target.value as ProviderId);
              setModel("");
            }}
          >
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="small">
          {t("Model")}{" "}
          <input list="compare-models" value={model} placeholder={t("Model")} onChange={(e) => setModel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void go()} />
          <datalist id="compare-models">
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.free ? t("Free") : ""}
              </option>
            ))}
          </datalist>
        </label>
        {models.find((m) => m.id === model)?.free && <Pill tone="success">{t("Free")}</Pill>}
        <button className="btn btn-primary btn-small" disabled={!model.trim() || busy || (provider === first.reply?.provider && model.trim() === first.reply?.model)} onClick={() => void go()}>
          {busy ? t("Asking…") : t("Ask this model too")}
        </button>
        <button className="btn btn-ghost btn-small" onClick={() => setOpen(false)}>
          {t("Close")}
        </button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {other && (
        <div className="compare-grid">
          {column(first, t("First answer"))}
          {column(other, t("Second answer"))}
        </div>
      )}
    </section>
  );
}
