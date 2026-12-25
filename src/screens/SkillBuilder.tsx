// PRD S8 and S10: make a skill without code, try it on a real request,
// save it to this company, export it, or offer it to the community store,
// where people review it before anyone else can install it.
import { useEffect, useMemo, useState } from "react";
import { backend } from "../backend";
import { spec } from "../domain/departments";
import { systemPrompt } from "../domain/prompts";
import { EMPTY_DRAFT, buildSkill, checkSkill, parseSkill, slug, submissionUrl, type SkillDraft } from "../domain/skillBuilder";
import type { DepartmentId } from "../domain/types";
import { t } from "../i18n";
import { floors, skillsFor, useStore } from "../store";
import { Markdown } from "../ui/Markdown";
import { openLink } from "../ui/links";
import { Alert, Field, FormGrid, Pill, toast } from "../design/kit";

const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));
const DRAFT_KEY = "nexart-hq:skill-draft";

function loadDraft(): SkillDraft {
  try {
    return { ...EMPTY_DRAFT, ...(JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") as Partial<SkillDraft>) };
  } catch {
    return EMPTY_DRAFT;
  }
}

export function SkillBuilder() {
  const { snapshot, ai, apply } = useStore();
  const open = floors(snapshot).filter((f) => f.id !== "board");
  const [d, setD] = useState<SkillDraft>(() => {
    const saved = loadDraft();
    return open.some((f) => f.id === saved.department) ? saved : { ...saved, department: open[0]?.id ?? "ceo" };
  });
  const [taken, setTaken] = useState<string[]>([]);
  const [sample, setSample] = useState("");
  const [trial, setTrial] = useState<{ text: string; busy: boolean; error: string | null }>({ text: "", busy: false, error: null });
  const [showText, setShowText] = useState(false);

  useEffect(() => {
    backend.skillsCatalog().then(
      (c) => setTaken(c.map((x) => x.id)),
      () => setTaken([]),
    );
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch {
      /* draft kept for this session */
    }
  }, [d]);

  const mine = skillsFor(snapshot).filter((s) => s.source === "made here");
  const storeIds = useMemo(() => taken.filter((id) => !mine.some((m) => m.id === id)), [taken, mine]);
  const problems = checkSkill(d, storeIds);
  const text = buildSkill(d);
  const id = slug(d.title);
  const set = (patch: Partial<SkillDraft>) => setD((x) => ({ ...x, ...patch }));

  const tryIt = async () => {
    if (!snapshot || !ai?.provider || !ai.model) return setTrial({ text: "", busy: false, error: t("Connect an AI provider in Settings to try the skill.") });
    const floor = snapshot.state.departments.find((f) => f.id === d.department);
    if (!floor) return;
    setTrial({ text: "", busy: true, error: null });
    try {
      const body = text.replace(/^---[\s\S]*?\n---\n/, "");
      const reply = await backend.aiChat(
        { provider: ai.provider, model: ai.model, system: systemPrompt(snapshot.brief, floor, { active: { title: d.title, body } }), messages: [{ role: "user", content: sample.trim() }] },
        floor.id,
        undefined,
        true,
      );
      setTrial({ text: reply.text, busy: false, error: null });
    } catch (e) {
      setTrial({ text: "", busy: false, error: message(e) });
    }
  };

  const save = async () => {
    if (await apply(() => backend.skillCreate(d.title.trim(), text, d.department))) toast(t("“{title}” is now a skill of {floor}.", { title: d.title.trim(), floor: t(spec(d.department).name) }), "success");
  };

  const exportIt = async () => {
    try {
      const where = await backend.shareSave(`${id}.SKILL.md`, btoa(unescape(encodeURIComponent(text))));
      toast(t("Saved: {file}", { file: where }), "success");
    } catch (e) {
      toast(message(e), "error");
    }
  };

  const edit = async (skillId: string) => {
    const parsed = parseSkill(await backend.skillRead(skillId));
    if (parsed) setD(parsed);
  };

  return (
    <div className="skill-builder">
      <p className="muted">{t("Teach a floor one job in your own words. The skill is plain text: no code, nothing that runs.")}</p>
      {mine.length > 0 && (
        <p className="small">
          {t("Made here:")}{" "}
          {mine.map((m) => (
            <button key={m.id} className="chip" onClick={() => void edit(m.id)}>
              {m.title}
            </button>
          ))}
        </p>
      )}
      <section className="card settings-block">
        <FormGrid>
          <Field label={t("Title")} hint={id ? t("Saved as {id}", { id }) : undefined}>
            <input value={d.title} maxLength={60} placeholder={t("Wedding quote")} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label={t("Floor")}>
            <select value={d.department} onChange={(e) => set({ department: e.target.value as DepartmentId })}>
              {open.map((f) => (
                <option key={f.id} value={f.id}>
                  {t(f.name)}
                </option>
              ))}
            </select>
          </Field>
        </FormGrid>
        <Field label={t("When should the agent use it?")}>
          <input value={d.when} placeholder={t("A couple asks for a price for their wedding.")} onChange={(e) => set({ when: e.target.value })} />
        </Field>
        <Field label={t("How is the work done?")} hint={t("One step per line.")}>
          <textarea rows={4} value={d.method} placeholder={t("Ask the date and the number of guests\nUse the price list\nAdd travel costs")} onChange={(e) => set({ method: e.target.value })} />
        </Field>
        <Field label={t("What does the result look like?")} hint={t("One line per part.")}>
          <textarea rows={3} value={d.output} placeholder={t("A short quote\nThree options, from simple to full")} onChange={(e) => set({ output: e.target.value })} />
        </Field>
        <Field label={t("What should it never do?")} hint={t("Optional.")}>
          <textarea rows={2} value={d.rules} placeholder={t("Never promise a date before it is confirmed")} onChange={(e) => set({ rules: e.target.value })} />
        </Field>
        {problems.length > 0 && (
          <ul className="small builder-problems">
            {problems.map((p) => (
              <li key={p}>{t(p)}</li>
            ))}
          </ul>
        )}
        <details open={showText} onToggle={(e) => setShowText((e.target as HTMLDetailsElement).open)}>
          <summary className="small">{t("See the skill as the agent reads it")}</summary>
          <pre className="builder-text">{text}</pre>
        </details>
      </section>

      <section className="card settings-block">
        <h2 className="section-h">{t("Try it")}</h2>
        <Field label={t("A real request")} hint={t("Sent to your AI provider with the skill. Nothing is saved.")}>
          <textarea rows={2} value={sample} placeholder={t("Prepare a quote for 80 guests on 14 June.")} onChange={(e) => setSample(e.target.value)} />
        </Field>
        <button className="btn btn-small" disabled={trial.busy || !sample.trim() || problems.length > 0} onClick={() => void tryIt()}>
          {trial.busy ? t("Trying…") : t("Try the skill")}
        </button>
        {trial.error && <Alert tone="error">{trial.error}</Alert>}
        {trial.text && <Markdown className="approval-content" text={trial.text} />}
      </section>

      <div className="approval-actions">
        <button className="btn btn-primary" disabled={problems.length > 0} onClick={() => void save()}>
          {mine.some((m) => m.id === id) ? t("Save the new version") : t("Save to this company")}
        </button>
        <button className="btn" disabled={problems.length > 0} onClick={() => void exportIt()}>
          {t("Export the file")}
        </button>
        <button className="btn btn-ghost" disabled={problems.length > 0} onClick={() => void openLink(submissionUrl(d, text))} title={t("Opens a pre-filled page in your browser. Nothing is sent until you post it there.")}>
          {t("Offer it to the community")} <Pill tone="neutral">{t("reviewed by people")}</Pill>
        </button>
        <button className="btn btn-ghost" onClick={() => setD({ ...EMPTY_DRAFT, department: d.department })}>
          {t("Start over")}
        </button>
      </div>
      <p className="muted small">{t("Community skills are read by a person before they enter the store, then signed like every store skill. Share only what you wrote, with no client or personal data.")}</p>
    </div>
  );
}
