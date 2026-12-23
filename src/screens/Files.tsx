import { useState } from "react";
import { backend } from "../backend";
import { DEPARTMENTS } from "../domain/departments";
import { floors, useStore } from "../store";
import { t } from "../i18n";

/** Everything the company produced, as normal files (PRD principle 6). */
export function FilesScreen() {
  const { snapshot } = useStore();
  const [note, setNote] = useState<string | null>(null);
  if (!snapshot) return null;

  const approved = snapshot.state.approvals.filter((a) => a.file);
  const open = (rel?: string) => backend.reveal(rel).catch((e: unknown) => setNote(e instanceof Error ? e.message : String(e)));

  const rows: { name: string; where: string; rel: string }[] = [
    { name: t("Company Brief"), where: t("Read by every agent"), rel: "company.md" },
    { name: t("Decisions"), where: t("Board"), rel: "board/decisions.md" },
    ...floors(snapshot)
      .filter((d) => d.id !== "board")
      .map((d) => ({ name: t("{floor} charter", { floor: t(d.name) }), where: t(d.name), rel: `departments/${d.id}/charter.md` })),
    ...approved.map((a) => ({ name: a.title, where: t(DEPARTMENTS[a.departmentId].name), rel: a.file as string })),
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="title page-title">{t("Files")}</h1>
          <p className="muted">
            {t("Normal files in a normal folder. You can open them without Nexart HQ:")}{" "}<code className="path">{snapshot.root}</code>
          </p>
        </div>
        {backend.kind === "desktop" && (
          <button className="btn btn-primary" onClick={() => open()}>
            {t("Open the folder")}
          </button>
        )}
      </header>

      {note && <p className="muted small">{note}</p>}

      <table className="files card">
        <thead>
          <tr>
            <th>{t("Name")}</th>
            <th>{t("Floor")}</th>
            <th>{t("Path")}</th>
            <th>
              <span className="sr-only">{t("Actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.rel}>
              <td>{r.name}</td>
              <td className="muted">{r.where}</td>
              <td className="muted small">{r.rel}</td>
              <td>
                {backend.kind === "desktop" && (
                  <button className="btn btn-ghost btn-small" onClick={() => open(r.rel)}>
                    {t("Open")}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {approved.length === 0 && <p className="muted small">{t("Approved work will be listed here, one file each.")}</p>}
    </div>
  );
}
