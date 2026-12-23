import { useEffect, useMemo, useState } from "react";
import { backend } from "../backend";
import { DEPARTMENTS } from "../domain/departments";
import type { CatalogSkill, DepartmentId } from "../domain/types";
import { floors, skillsFor, useStore } from "../store";
import { Markdown } from "../ui/Markdown";
import "./skills.css";

/**
 * Skills (PRD 12): what each floor knows how to do. The starter set ships
 * with the app; each one is checked against its checksum and scanned before
 * it is copied into the company's skills/ folder.
 */
export function SkillsScreen() {
  const { snapshot, apply } = useStore();
  const [catalog, setCatalog] = useState<CatalogSkill[]>([]);
  const [preview, setPreview] = useState<{ id: string; text: string } | null>(null);
  const [filter, setFilter] = useState<DepartmentId | "all">("all");

  useEffect(() => {
    backend.skillsCatalog().then(setCatalog, () => setCatalog([]));
  }, []);

  const open = useMemo(() => floors(snapshot).filter((f) => f.id !== "board"), [snapshot]);
  if (!snapshot) return null;
  const installed = skillsFor(snapshot);
  const isInstalled = (id: string) => installed.some((s) => s.id === id);
  const shown = catalog.filter((c) => filter === "all" || c.department === filter);
  const openIds = open.map((f) => f.id as DepartmentId);

  const show = async (id: string) => {
    if (preview?.id === id) return setPreview(null);
    const text = await backend.skillRead(id).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
    setPreview({ id, text });
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title page-title">Skills</h1>
          <p className="muted">
            Each skill teaches one floor one job. {installed.length} installed in <code className="path">skills/</code>. Agents see one line per skill and read
            the full text of only the one a request needs, which keeps requests small.
          </p>
        </div>
        <label className="small">
          Floor{" "}
          <select value={filter} onChange={(e) => setFilter(e.target.value as DepartmentId | "all")}>
            <option value="all">All floors</option>
            {(Object.keys(DEPARTMENTS) as DepartmentId[])
              .filter((id) => id !== "board")
              .map((id) => (
                <option key={id} value={id}>
                  {DEPARTMENTS[id].name}
                </option>
              ))}
          </select>
        </label>
      </header>

      <ul className="skills-grid">
        {shown.map((c) => {
          const on = isInstalled(c.id);
          const floorOpen = openIds.includes(c.department);
          return (
            <li key={c.id} className={`card skill ${on ? "on" : ""}`}>
              <div className="skill-head">
                <h2 className="skill-title">{c.title}</h2>
                {on ? <span className="pill ok-pill">Installed</span> : <span className="pill">Available</span>}
              </div>
              <p className="small">{c.description}</p>
              <p className="muted small">
                {DEPARTMENTS[c.department].name} · version {c.version} · {c.level} · by {c.author} · checksum <code title={c.sha256}>{c.sha256.slice(0, 8)}</code>
              </p>
              <div className="skill-actions">
                {on ? (
                  <>
                    <button className="btn btn-small" onClick={() => void show(c.id)}>
                      {preview?.id === c.id ? "Hide" : "Read it"}
                    </button>
                    <button className="btn btn-small btn-ghost" onClick={() => void apply(() => backend.skillRemove(c.id))}>
                      Remove
                    </button>
                  </>
                ) : (
                  <button
                    className="btn btn-small btn-primary"
                    disabled={!floorOpen}
                    title={floorOpen ? "Check and install" : `Open the ${DEPARTMENTS[c.department].name} floor first`}
                    onClick={() => void apply(() => backend.skillInstall(c.id))}
                  >
                    Install
                  </button>
                )}
                {!floorOpen && !on && <span className="muted small">Needs the {DEPARTMENTS[c.department].name} floor</span>}
              </div>
              {preview?.id === c.id && <Markdown className="skill-preview" text={preview.text} />}
            </li>
          );
        })}
      </ul>
      {!catalog.length && <p className="muted">The skill catalog could not be read.</p>}
      <p className="muted small">
        Removing a skill moves its file to <code>.nexart/removed-skills</code>; nothing is deleted. Skills that fail their checksum or contain hidden instructions
        are refused and noted in the floor log.
      </p>
    </div>
  );
}
