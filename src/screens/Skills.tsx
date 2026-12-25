import { useEffect, useMemo, useState } from "react";
import { LEVEL } from "./labels";
import { backend } from "../backend";
import { DEPARTMENTS, spec } from "../domain/departments";
import type { CatalogSkill, DepartmentId, InstalledSkill, LinkPreview, StoreCatalog } from "../domain/types";
import { t } from "../i18n";
import { floors, skillsFor, useStore } from "../store";
import { Markdown } from "../ui/Markdown";
import { Alert, Pill, Tabs } from "../design/kit";
import { SkillBuilder } from "./SkillBuilder";

// Known messages are translated; others (from providers or the system) are shown as they come.
const message = (e: unknown) => t(e instanceof Error ? e.message : String(e));
type Tab = "installed" | "store" | "link" | "make";

/**
 * Skills (PRD 12): what each floor knows how to do. The starter set ships
 * with the app; the Skill Store adds more from a signed catalog; any other
 * link is shown in full before it can be installed.
 */
export function SkillsScreen() {
  const [tab, setTab] = useState<Tab>("installed");
  const { snapshot } = useStore();
  if (!snapshot) return null;
  const n = skillsFor(snapshot).length;
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Skills")}</h1>
          <p className="muted">{t("Each skill teaches one floor one job. Agents see one line per skill and read the full text of only the one a request needs.")}</p>
        </div>
        <Tabs<Tab>
          label={t("Skills")}
          value={tab}
          onChange={setTab}
          items={[
            { id: "installed", label: t("Installed"), count: n, tone: "quiet" },
            { id: "store", label: t("Skill Store") },
            { id: "link", label: t("From a link") },
            { id: "make", label: t("Make a skill") },
          ]}
        />
      </header>
      {tab === "installed" && <Installed />}
      {tab === "store" && <Store />}
      {tab === "link" && <FromLink />}
      {tab === "make" && <SkillBuilder />}
    </div>
  );
}

function FloorFilter({ value, onChange }: { value: DepartmentId | "all"; onChange(v: DepartmentId | "all"): void }) {
  return (
    <label className="small">
      {t("Floor")}{" "}
      <select value={value} onChange={(e) => onChange(e.target.value as DepartmentId | "all")}>
        <option value="all">{t("All floors")}</option>
        {(Object.keys(DEPARTMENTS) as DepartmentId[])
          .filter((id) => id !== "board")
          .map((id) => (
            <option key={id} value={id}>
              {t(spec(id).name)}
            </option>
          ))}
      </select>
    </label>
  );
}

const SOURCE: Record<string, string> = {
  bundled: "Comes with the app",
  store: "Skill Store, signed",
  "unverified store": "Unverified store",
  link: "From a link, unverified",
};

function SkillCard(props: {
  c: CatalogSkill;
  installed: InstalledSkill | undefined;
  floorOpen: boolean;
  preview: string | null;
  onPreview(): void;
  onInstall(): void;
  extra?: React.ReactNode;
}) {
  const { c, installed } = props;
  const { apply } = useStore();
  const update = installed && installed.sha256 !== c.sha256;
  return (
    <li className="card skill">
      <div className="skill-head">
        <h2 className="skill-title">{c.title}</h2>
        {update ? <Pill tone="accent">{t("Update: {version}", { version: c.version })}</Pill> : installed ? <Pill>{t("Installed")}</Pill> : null}
      </div>
      <p className="small">{c.description}</p>
      <p className="skill-level">
        <Pill tone={LEVEL[c.level]?.tone ?? "warning"} title={t(LEVEL[c.level]?.help ?? "Not a known level: it is treated as running code and refused.")}>
          {t(LEVEL[c.level]?.name ?? "Unknown level")}
        </Pill>
      </p>
      {update && "changes" in c && typeof c.changes === "string" && c.changes && (
        <Alert tone="info" title={t("What changed in version {v}", { v: c.version })}>
          {c.changes}
        </Alert>
      )}
      <p className="muted small">
        {t(spec(c.department).name)} · {t("version {v}", { v: installed?.version ?? c.version })} · {t("by {who}", { who: c.author })} ·{" "}
        {t("checksum")} <code title={c.sha256}>{c.sha256.slice(0, 8)}</code>
        {installed?.source && <> · {t(SOURCE[installed.source] ?? installed.source)}</>}
      </p>
      {props.extra}
      <div className="skill-actions">
        <button className="btn btn-small" onClick={props.onPreview}>
          {props.preview !== null ? t("Hide") : t("Read it")}
        </button>
        {(!installed || update) && (
          <button
            className="btn btn-small btn-primary"
            disabled={!props.floorOpen}
            title={props.floorOpen ? t("Check and install") : t("Open the {floor} floor first", { floor: t(spec(c.department).name) })}
            onClick={props.onInstall}
          >
            {update ? t("Update") : t("Install")}
          </button>
        )}
        {installed?.previous && (
          <button className="btn btn-small btn-ghost" onClick={() => void apply(() => backend.skillRollback(installed.id))}>
            {t("Back to version {v}", { v: installed.previous.version })}
          </button>
        )}
        {installed && (
          <button className="btn btn-small btn-ghost" onClick={() => void apply(() => backend.skillRemove(installed.id))}>
            {t("Remove")}
          </button>
        )}
        {!props.floorOpen && !installed && <span className="muted small">{t("Needs the {floor} floor", { floor: t(spec(c.department).name) })}</span>}
      </div>
      {props.preview !== null && <Markdown className="skill-preview" text={props.preview} />}
    </li>
  );
}


function usePreview(read: (id: string) => Promise<string>) {
  const [preview, setPreview] = useState<{ id: string; text: string } | null>(null);
  const toggle = async (id: string) => {
    if (preview?.id === id) return setPreview(null);
    setPreview({ id, text: await read(id).catch((e: unknown) => message(e)) });
  };
  return { textFor: (id: string) => (preview?.id === id ? preview.text : null), toggle };
}

function Installed() {
  const { snapshot, apply } = useStore();
  const [catalog, setCatalog] = useState<CatalogSkill[]>([]);
  const [filter, setFilter] = useState<DepartmentId | "all">("all");
  const preview = usePreview((id) => backend.skillRead(id));
  useEffect(() => {
    backend.skillsCatalog().then(setCatalog, () => setCatalog([]));
  }, []);
  const openIds = useMemo(() => floors(snapshot).map((f) => f.id), [snapshot]);
  if (!snapshot) return null;
  const installed = skillsFor(snapshot);
  // Bundled skills, plus anything installed from the store or a link.
  const extra: CatalogSkill[] = installed
    .filter((s) => !catalog.some((c) => c.id === s.id))
    .map((s) => ({ ...s, level: "text", author: s.source ?? "", bytes: 0 }));
  const list = [...catalog, ...extra].filter((c) => filter === "all" || c.department === filter);
  list.sort((a, b) => Number(installed.some((s) => s.id === b.id)) - Number(installed.some((s) => s.id === a.id)));

  return (
    <>
      <div className="week-bar">
        <span className="muted small">{t("Installed skills live in the company's skills/ folder.")}</span>
        <span className="spacer" />
        <FloorFilter value={filter} onChange={setFilter} />
      </div>
      <ul className="skills-grid">
        {list.map((c) => {
          const inst = installed.find((s) => s.id === c.id);
          return (
            <SkillCard
              key={c.id}
              // Updates are offered in the Store tab; here the card shows what is installed.
              c={inst ? { ...c, sha256: inst.sha256, version: inst.version } : c}
              installed={inst}
              floorOpen={openIds.includes(c.department)}
              preview={preview.textFor(c.id)}
              onPreview={() => void preview.toggle(c.id)}
              onInstall={() => void apply(() => backend.skillInstall(c.id))}
            />
          );
        })}
      </ul>
      <p className="muted small">{t("Removing a skill moves its file to .nexart/removed-skills; nothing is deleted. Skills that fail their checksum or contain hidden instructions are refused and noted in the floor log.")}</p>
    </>
  );
}

function Store() {
  const { snapshot, apply, ai, saveAi } = useStore();
  const [catalog, setCatalog] = useState<StoreCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [filter, setFilter] = useState<DepartmentId | "all">("all");
  const [address, setAddress] = useState(ai?.storeUrl ?? "");
  const preview = usePreview((id) => backend.storePreview(id));

  const load = () => {
    setError(null);
    backend.storeCatalog().then(setCatalog, (e: unknown) => setError(message(e)));
  };
  useEffect(load, []);

  const openIds = floors(snapshot).map((f) => f.id);
  const installed = skillsFor(snapshot);
  const categories = [...new Set((catalog?.skills ?? []).map((s) => s.category).filter(Boolean))];
  const needle = q.trim().toLowerCase();
  const list = (catalog?.skills ?? []).filter(
    (s) =>
      (filter === "all" || s.department === filter) &&
      (category === "all" || s.category === category) &&
      (!needle || `${s.title} ${s.description}`.toLowerCase().includes(needle)),
  );

  return (
    <>
      <div className="week-bar">
        <input className="store-search" placeholder={t("Search skills…")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search skills")} />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("Category")}>
          <option value="all">{t("All categories")}</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {t(c)}
            </option>
          ))}
        </select>
        <FloorFilter value={filter} onChange={setFilter} />
        <span className="spacer" />
        <button className="btn btn-small" onClick={load}>
          {t("Refresh")}
        </button>
      </div>

      {catalog && (
        <p className="small">
          {catalog.verified ? <span className="ok">● {t("Signed catalog, checked")}</span> : <span className="over">● {t("Unverified catalog: its signature is not ours. Install only what you trust.")}</span>}
          <span className="muted">
            {" "}
            · {catalog.name} · {t("updated {date}", { date: catalog.updated })}
          </span>
          {catalog.note && <span className="muted"> · {t(catalog.note)}</span>}
        </p>
      )}
      {error && (
        <Alert tone="error">{error}</Alert>
      )}

      <ul className="skills-grid">
        {list.map((s) => (
          <SkillCard
            key={s.id}
            c={s}
            installed={installed.find((i) => i.id === s.id)}
            floorOpen={openIds.includes(s.department)}
            preview={preview.textFor(s.id)}
            onPreview={() => void preview.toggle(s.id)}
            onInstall={() => void apply(() => backend.storeInstall(s.id))}
            extra={
              <p className="muted small">
                {s.category && <>{t(s.category)} · </>}
                {s.license && <>{t("license {l}", { l: s.license })} · </>}
                {t("What changed: {c}", { c: s.changes })}
              </p>
            }
          />
        ))}
      </ul>
      {catalog && !list.length && <p className="muted">{t("No skill matches.")}</p>}

      <details className="usage-how">
        <summary>{t("Store address")}</summary>
        <p className="small muted">{t("The official store is built into the app. You can add one more address (https). A store not signed with our key is marked unverified.")}</p>
        <div className="budget-row">
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://…" className="input-wide" />
          <button className="btn btn-small" onClick={() => void saveAi({ storeUrl: address.trim() || null }).then(load)}>
            {t("Save")}
          </button>
        </div>
      </details>
    </>
  );
}

function FromLink() {
  const { snapshot, apply } = useStore();
  const [url, setUrl] = useState("");
  const [p, setP] = useState<LinkPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dept, setDept] = useState<DepartmentId>("ceo");
  const [done, setDone] = useState(false);
  const open = floors(snapshot).filter((f) => f.id !== "board");

  return (
    <section className="card settings-block link-install">
      <p className="rule-box small">{t("Skills from a link are not checked by Nexart HQ. Read the whole text before you install it: a skill tells an agent what to do.")}</p>
      <form
        className="budget-row"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setP(null);
          setDone(false);
          backend.linkPreview(url).then(setP, (err: unknown) => setError(message(err)));
        }}
      >
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/SKILL.md" className="grow" aria-label={t("Link to a SKILL.md file")} />
        <button className="btn btn-small" disabled={!url.startsWith("https://")}>
          {t("Read it first")}
        </button>
      </form>
      {error && <Alert tone="error">{error}</Alert>}
      {p && (
        <>
          <h3 className="section-h">
            {p.title} <span className="muted small">· {t("checksum")} <code>{p.sha256.slice(0, 12)}</code></span>
          </h3>
          <p className="small">{p.description}</p>
          {p.risks.length ? (
            <Alert tone="error" title={t("Blocked")}>{t("Blocked: this skill {why}.", { why: p.risks.join(", ") })}</Alert>
          ) : (
            <Alert tone="success">{t("The scan found no hidden instructions, requests for secrets or network commands.")}</Alert>
          )}
          <pre className="skill-source">{p.text}</pre>
          {!p.risks.length && !done && (
            <div className="budget-row">
              <label className="small">
                {t("Floor")}{" "}
                <select value={dept} onChange={(e) => setDept(e.target.value as DepartmentId)}>
                  {open.map((f) => (
                    <option key={f.id} value={f.id}>
                      {t(f.name)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn btn-primary btn-small" onClick={() => void apply(() => backend.linkInstall(p.url, p.sha256, dept)).then((ok) => setDone(ok))}>
                {t("I read it. Install this exact text")}
              </button>
            </div>
          )}
          {done && <p className="small ok">✓ {t("Installed. It is marked “from a link, unverified”.")}</p>}
        </>
      )}
    </section>
  );
}
