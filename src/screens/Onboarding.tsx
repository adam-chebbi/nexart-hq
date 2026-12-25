import { useEffect, useMemo, useState } from "react";
import { DEPARTMENTS, spec, sortFloors } from "../domain/departments";
import {
  CURRENCIES,
  PACKS,
  STAGES,
  TEAMS,
  TIME_EATERS,
  adaptiveQuestions,
  detectPack,
  emptyProfile,
  suggestFloors,
  suggestNames,
  type AdaptiveQuestion,
  UNDECIDED,
} from "../domain/onboarding";
import { companyName, planCompany } from "../domain/starter";
import type { DepartmentId, Profile } from "../domain/types";
import { useStore } from "../store";
import { Mark, PRODUCT_NAME, Wordmark } from "../ui/brand";
import { englishName, nativeName, t } from "../i18n";
import { backend } from "../backend";
import { Icon } from "../design/kit";
import { MAX_FILE, TEXT_FILE, applySuggestion, fromSite, fromText, type Suggestion } from "../domain/prefill";
import { VoiceButton } from "./Voice";

const DRAFT_KEY = "nexart-hq:onboarding-draft";

type Step =
  | { kind: "sentence" }
  | { kind: "name" }
  | { kind: "stage" }
  | { kind: "team" }
  | { kind: "time" }
  | { kind: "locale" }
  | { kind: "adaptive"; q: AdaptiveQuestion }
  | { kind: "agreement" };

const CORE: Step[] = [{ kind: "sentence" }, { kind: "name" }, { kind: "stage" }, { kind: "team" }, { kind: "time" }, { kind: "locale" }];

interface Draft {
  profile: Profile;
  index: number;
  /** Adaptive questions are chosen once the core answers are in, then kept stable. */
  adaptive: AdaptiveQuestion[] | null;
  floors: DepartmentId[] | null;
}

function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (raw) return JSON.parse(raw) as Draft;
  } catch {
    /* start fresh */
  }
  return { profile: emptyProfile(), index: 0, adaptive: null, floors: null };
}

const DEMO: Profile = {
  sentence: "I sell handmade candles on Instagram.",
  name: "Lumina Candles (demo)",
  stage: "started",
  team: "solo",
  timeEaters: ["customers", "content", "admin"],
  language: "en",
  currency: "EUR",
  pack: "shop-online",
  details: { orders_from: "Instagram messages", orders_week: "10 to 50", customers_ask: "Delivery time" },
};

export function Onboarding() {
  const create = useStore((s) => s.create);
  const [draft, setDraft] = useState<Draft>(loadDraft);
  const [opening, setOpening] = useState(false);
  const { profile, index } = draft;

  // N6: closing the app keeps the progress.
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* progress kept in memory only */
    }
  }, [draft]);

  const steps: Step[] = useMemo(
    () => [...CORE, ...(draft.adaptive ?? []).map((q) => ({ kind: "adaptive", q }) as Step), { kind: "agreement" }],
    [draft.adaptive],
  );
  const step = steps[Math.min(index, steps.length - 1)];
  const floors = draft.floors ?? suggestFloors(profile);

  const update = (patch: Partial<Profile>) => setDraft((d) => ({ ...d, profile: { ...d.profile, ...patch } }));

  // Adaptive questions follow the core answers (N4). They are chosen when the
  // core is done, ignoring earlier adaptive answers so the list stays stable
  // when the user goes back; those answers stay filled in.
  const chooseAdaptive = (p: Profile) => adaptiveQuestions({ ...p, details: {} });

  const next = () =>
    setDraft((d) => {
      const adaptive = d.index === CORE.length - 1 ? chooseAdaptive(d.profile) : d.adaptive;
      return { ...d, adaptive, index: d.index + 1 };
    });
  const back = () => setDraft((d) => ({ ...d, index: Math.max(0, Math.min(d.index, steps.length - 1) - 1) }));
  const jumpTo = (kind: Step["kind"]) => setDraft((d) => ({ ...d, index: Math.max(0, steps.findIndex((s) => s.kind === kind)) }));
  const skipRest = () =>
    setDraft((d) => {
      const adaptive = d.adaptive ?? chooseAdaptive(d.profile);
      return { ...d, adaptive, index: CORE.length + adaptive.length };
    });

  const open = async (p: Profile, f: DepartmentId[]) => {
    setOpening(true);
    try {
      await create(planCompany(p, f));
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* nothing to clear */
      }
    } catch {
      setOpening(false);
    }
  };

  const canContinue = step.kind !== "sentence" || profile.sentence.trim().length > 2;
  const isLast = step.kind === "agreement";

  return (
    <div className="onb">
      <header className="onb-head">
        <div className="onb-brand">
          <Wordmark height={20} />
          <span className="hq">{t("HQ")}</span>
        </div>
        {index === 0 && (
          <button className="btn btn-ghost btn-small" onClick={() => open(DEMO, suggestFloors(DEMO))} disabled={opening}>
            {t("Just looking? Open a demo company")}
          </button>
        )}
      </header>

      <main className="onb-body">
        <section className="onb-ask" aria-live="polite">
          <StepView step={step} profile={profile} floors={floors} update={update} setFloors={(f) => setDraft((d) => ({ ...d, floors: f }))} onEnter={() => canContinue && next()} />

          <footer className="onb-foot">
            <Progress total={steps.length} index={Math.min(index, steps.length - 1)} />
            <div className="onb-actions">
              {index > 0 && (
                <button className="btn btn-ghost" onClick={back}>
                  {t("Back")}
                </button>
              )}
              {!isLast && step.kind !== "sentence" && (
                <button className="btn btn-ghost" onClick={index >= CORE.length ? skipRest : next}>
                  {index >= CORE.length ? t("Skip the rest") : t("Skip")}
                </button>
              )}
              {isLast ? (
                <>
                  <button className="btn" onClick={() => jumpTo("sentence")}>
                    {t("Change something")}
                  </button>
                  <button className="btn btn-primary" onClick={() => open(profile, floors)} disabled={opening}>
                    {opening ? t("Opening…") : t("Looks right, open the doors")}
                  </button>
                </>
              ) : (
                <button className="btn btn-primary" onClick={next} disabled={!canContinue}>
                  {t("Continue")}
                </button>
              )}
            </div>
          </footer>
        </section>

        <Understood profile={profile} floors={floors} onEdit={jumpTo} />
      </main>
    </div>
  );
}

function Progress({ total, index }: { total: number; index: number }) {
  return (
    <div className="onb-dots" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1} aria-label={`Question ${index + 1} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={i <= index ? "on" : ""} />
      ))}
    </div>
  );
}

interface StepProps {
  step: Step;
  profile: Profile;
  floors: DepartmentId[];
  update(p: Partial<Profile>): void;
  setFloors(f: DepartmentId[]): void;
  onEnter(): void;
}

function StepView({ step, profile, floors, update, setFloors, onEnter }: StepProps) {
  const [otherOpen, setOtherOpen] = useState(false);
  useEffect(() => setOtherOpen(false), [step]);

  switch (step.kind) {
    case "sentence":
      return (
        <Ask title={t("What are we building?")} hint="One sentence is enough. You can change it later.">
          <textarea
            autoFocus
            className="onb-input onb-sentence"
            placeholder={t("I sell handmade candles on Instagram.")}
            value={profile.sentence}
            maxLength={280}
            onChange={(e) => update({ sentence: e.target.value, pack: detectPack(e.target.value) })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                onEnter();
              }
            }}
          />
          <Prefill update={update} />
        </Ask>
      );
    case "name": {
      const ideas = suggestNames(profile.sentence);
      return (
        <Ask title={t("What is the company called?")} hint="Not sure yet? That's fine. Pick an idea or skip.">
          <input
            autoFocus
            className="onb-input"
            placeholder={t("Company name")}
            value={profile.name ?? ""}
            maxLength={60}
            onChange={(e) => update({ name: e.target.value || null })}
            onKeyDown={(e) => e.key === "Enter" && onEnter()}
          />
          <div className="chips">
            <span className="muted">{t("Ideas:")}</span>
            {ideas.map((n) => (
              <button key={n} className="chip" onClick={() => update({ name: n })}>
                {n}
              </button>
            ))}
          </div>
        </Ask>
      );
    }
    case "stage":
      return (
        <Ask title={t("Where are you now?")}>
          <Choices options={STAGES} selected={profile.stage ? [profile.stage] : []} onPick={(v) => update({ stage: v })} />
        </Ask>
      );
    case "team":
      return (
        <Ask title={t("Who works with you?")}>
          <Choices options={TEAMS} selected={profile.team ? [profile.team] : []} onPick={(v) => update({ team: v })} />
        </Ask>
      );
    case "time":
      return (
        <Ask title={t("What takes most of your time?")} hint="Choose up to three. These floors open first.">
          <Choices
            options={TIME_EATERS}
            selected={profile.timeEaters}
            onPick={(v) => {
              const has = profile.timeEaters.includes(v);
              if (!has && profile.timeEaters.length >= 3) return;
              update({ timeEaters: has ? profile.timeEaters.filter((t) => t !== v) : [...profile.timeEaters, v] });
            }}
          />
          {profile.timeEaters.length === 0 && <p className="muted small">{t("Don't know yet? Go on: I'll open the floors companies like yours start with, and the CEO floor will help you find out.")}</p>}
        </Ask>
      );
    case "locale":
      return (
        <Ask title={t("Which language and currency?")}>
          <div className="onb-row">
            <Choices
              options={[
                { value: "en", label: "English" },
                { value: "fr", label: "Français" },
                { value: "ar", label: "العربية" },
              ]}
              selected={[profile.language]}
              onPick={(v) => update({ language: v as Profile["language"] })}
            />
          </div>
          <div className="chips">
            {CURRENCIES.map((c) => (
              <button key={c} className={`chip ${profile.currency === c ? "on" : ""}`} aria-pressed={profile.currency === c} onClick={() => update({ currency: c })}>
                {c}
              </button>
            ))}
          </div>
          <p className="muted small">{t("Agents write in this language. The interface language can be changed at any time in Settings.")}</p>
        </Ask>
      );
    case "adaptive": {
      const { q } = step;
      const value = profile.details[q.id];
      const setValue = (v: string) => update({ details: { ...profile.details, [q.id]: v } });
      return (
        <Ask title={t(q.question)} hint={<WhyIAsk text={t(q.why)} />}>
          <Choices options={q.choices.map((c) => ({ value: c, label: t(c) }))} selected={value ? [value] : []} onPick={setValue} />
          <button className={`chip ${value === UNDECIDED ? "on" : ""}`} aria-pressed={value === UNDECIDED} onClick={() => setValue(UNDECIDED)}>
            {t("I don't know yet")}
          </button>
          {value === UNDECIDED && <p className="muted small">{t("That's fine. The CEO floor will give you a common starting point to keep or change.")}</p>}
          {otherOpen ? (
            <input autoFocus className="onb-input" placeholder={t("Your answer")} onBlur={(e) => e.target.value && setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onEnter()} />
          ) : (
            <button className="chip" onClick={() => setOtherOpen(true)}>
              {t("Other…")}
            </button>
          )}
        </Ask>
      );
    }
    case "agreement":
      return <Agreement profile={profile} floors={floors} setFloors={setFloors} />;
  }
}

function Agreement({ profile, floors, setFloors }: { profile: Profile; floors: DepartmentId[]; setFloors(f: DepartmentId[]): void }) {
  const optional = (Object.keys(DEPARTMENTS) as DepartmentId[]).filter((d) => d !== "board" && d !== "ceo");
  const toggle = (id: DepartmentId) => setFloors(floors.includes(id) ? floors.filter((f) => f !== id) : [...floors, id]);
  const work = sortFloors(floors.map((id) => ({ id }))).filter((f) => f.id !== "board" && f.id !== "ceo");

  return (
    <div className="agreement">
      <h1 className="title onb-q">{t("Here is what I understood.")}</h1>
      <p className="muted">
        {t("{name} {describe}. I'll open {n} floors.", { name: companyName(profile), describe: t(PACKS[profile.pack].describe), n: work.length + 2 })}
      </p>

      <h2 className="agreement-h">{t("Floors to open")}</h2>
      <div className="chips">
        <span className="chip on fixed">{t("Board (you)")}</span>
        <span className="chip on fixed">{t("CEO office")}</span>
        {optional.map((id) => (
          <button key={id} className={`chip ${floors.includes(id) ? "on" : ""}`} aria-pressed={floors.includes(id)} onClick={() => toggle(id)}>
            {t(spec(id).name)}
          </button>
        ))}
      </div>

      <h2 className="agreement-h">{t("What I'll do this week")}</h2>
      <ul>
        <li>{t("Prepare a first-week plan and {n} pieces of real work for you to check.", { n: Math.min(3, work.length) })}</li>
        <li>{t("Put every draft on your Approvals desk.")}</li>
        <li>{t("Save everything as normal files in your Documents folder, under {name}.", { name: PRODUCT_NAME })}</li>
      </ul>

      <h2 className="agreement-h">{t("What I'll never do without you")}</h2>
      <p className="muted">{t("Send, publish, spend, sign, delete for good, create accounts or share personal data.")}</p>
    </div>
  );
}

function Ask({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="ask">
      <h1 className="title onb-q">{title}</h1>
      {hint && <div className="muted ask-hint">{hint}</div>}
      <div className="ask-body">{children}</div>
    </div>
  );
}

function WhyIAsk({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <span>{text}</span>
  ) : (
    <button className="link" onClick={() => setOpen(true)}>
      {t("Why I ask")}
    </button>
  );
}

function Choices<T extends string>({ options, selected, onPick }: { options: { value: T; label: string }[]; selected: T[]; onPick(v: T): void }) {
  return (
    <div className="choices">
      {options.map((o) => {
        const on = selected.includes(o.value);
        return (
          <button key={o.value} className={`choice ${on ? "on" : ""}`} aria-pressed={on} onClick={() => onPick(o.value)}>
            <span className="tick" aria-hidden>
              {on ? "✓" : ""}
            </span>
            {t(o.label)}
          </button>
        );
      })}
    </div>
  );
}

type Field = "name" | "sentence" | "language" | "currency";

/** PRD N9: fill in from a website, a file or the owner's voice, always with confirmation. */
function Prefill({ update }: { update(p: Partial<Profile>): void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Suggestion | null>(null);
  const [keep, setKeep] = useState<Partial<Record<Field, boolean>>>({});
  const show = (s: Suggestion) => {
    const fields = (["name", "sentence", "language", "currency"] as Field[]).filter((f) => s[f]);
    if (!fields.length) return setError(t("Nothing useful was found there. Write the sentence yourself."));
    setError(null);
    setFound(s);
    setKeep(Object.fromEntries(fields.map((f) => [f, true])));
  };
  const readSite = async () => {
    setBusy(true);
    setError(null);
    try {
      show(fromSite(await backend.siteRead(url)));
    } catch (e) {
      setError(t(e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  };
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (!TEXT_FILE.test(file.name) || file.size > MAX_FILE) return setError(t("Choose a text file (.txt, .md or .html) under 500 KB."));
    const raw = await file.text();
    const text = /\.html?$/i.test(file.name) ? new DOMParser().parseFromString(raw, "text/html").body.innerText : raw;
    show(fromText(text, file.name));
  };
  const labels: Record<Field, string> = { name: t("Name"), sentence: t("What you do"), language: t("Language"), currency: t("Currency") };
  const value = (f: Field) => (f === "language" ? nativeName(found?.language ?? "en") : String(found?.[f] ?? ""));
  return (
    <details className="onb-prefill">
      <summary>{t("Fill this in for me, from my website, a file or my voice")}</summary>
      <div className="onb-prefill-row">
        <Icon name="globe" size={16} />
        <input className="onb-prefill-url" type="url" inputMode="url" placeholder="www.mycompany.com" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && url.trim() && void readSite()} aria-label={t("Website address")} />
        <button className="btn btn-small" disabled={!url.trim() || busy} onClick={() => void readSite()}>
          {busy ? t("Reading…") : t("Read it")}
        </button>
        <label className="btn btn-small">
          {t("Choose a file")}
          <input type="file" accept=".txt,.md,.markdown,.html,.htm,.csv" hidden onChange={(e) => void readFile(e.target.files?.[0])} />
        </label>
        <VoiceButton label={t("Tell me about the business")} onText={(words) => show(fromText(words, t("what you said")))} onError={setError} />
      </div>
      <p className="muted small">{t("The page or file is read on this computer. Your voice goes to your speech provider and only the words come back. Nothing is used until you say so.")}</p>
      {error && <p className="small error">{error}</p>}
      {found && (
        <div className="onb-found" role="group" aria-label={t("Suggestions")}>
          <p className="small">{t("Found in {source}:", { source: found.source })}</p>
          {(Object.keys(keep) as Field[]).map((f) => (
            <label key={f} className="check">
              <input type="checkbox" checked={!!keep[f]} onChange={(e) => setKeep((k) => ({ ...k, [f]: e.target.checked }))} />
              <span>
                <span className="muted">{labels[f]}:</span> {value(f)}
              </span>
            </label>
          ))}
          <div className="onb-actions">
            <button
              className="btn btn-primary btn-small"
              disabled={!Object.values(keep).some(Boolean)}
              onClick={() => {
                update(applySuggestion(found, keep));
                setFound(null);
              }}
            >
              {t("Use these")}
            </button>
            <button className="btn btn-ghost btn-small" onClick={() => setFound(null)}>
              {t("No thanks")}
            </button>
          </div>
        </div>
      )}
    </details>
  );
}

/** N3: the live card, editable at any moment. */
function Understood({ profile, floors, onEdit }: { profile: Profile; floors: DepartmentId[]; onEdit(kind: Step["kind"]): void }) {
  const label = <T extends string>(list: { value: T; label: string }[], v: T | null) => { const l = list.find((c) => c.value === v)?.label; return l ? t(l) : undefined; };
  const facts: [Step["kind"], string | undefined][] = [
    ["sentence", profile.sentence.trim() || undefined],
    ["stage", label(STAGES, profile.stage) && t("Stage: {stage}", { stage: label(STAGES, profile.stage)?.toLowerCase() ?? "" })],
    ["team", label(TEAMS, profile.team)],
    ["time", profile.timeEaters.length ? t("Time goes to {list}", { list: profile.timeEaters.map((x) => label(TIME_EATERS, x)?.toLowerCase()).join(", ") }) : undefined],
    ["locale", `${englishName(profile.language)}, ${profile.currency}`],
  ];

  return (
    <aside className="understood" aria-label={t("What I understood")}>
      <div className="understood-head">
        <Mark size={28} />
        <span>{t("What I understood")}</span>
      </div>
      <button className="understood-name title" onClick={() => onEdit("name")}>
        {profile.name || <span className="muted">{t("Name not chosen yet")}</span>}
      </button>
      <p className="understood-pack">{profile.sentence ? t(PACKS[profile.pack].label) : t("Tell me about the business")}</p>
      <ul>
        {facts.map(([kind, text]) =>
          text ? (
            <li key={kind}>
              <button onClick={() => onEdit(kind)}>{text}</button>
            </li>
          ) : null,
        )}
        {Object.entries(profile.details).map(([k, v]) => (
          <li key={k} className="muted">
            {v}
          </li>
        ))}
      </ul>
      {profile.sentence && (
        <>
          <p className="understood-sub">{t("I suggest these floors:")}</p>
          <p>
            {sortFloors(floors.map((id) => ({ id })))
              .filter((f) => f.id !== "board")
              .map((f) => t(spec(f.id).short))
              .join(" · ")}
          </p>
        </>
      )}
      <p className="understood-foot muted">{t("Something wrong? Click it to change it.")}</p>
    </aside>
  );
}
