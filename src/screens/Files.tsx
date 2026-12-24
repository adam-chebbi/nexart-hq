import { useState } from "react";
import { backend } from "../backend";
import { DEPARTMENTS } from "../domain/departments";
import { floors, useStore } from "../store";
import { t } from "../i18n";
import { Alert, EmptyState, Icon, PageHead, copyText, useContextMenu, type MenuItem } from "../design/kit";

interface Row {
  name: string;
  where: string;
  rel: string;
}

/** Everything the company produced, as normal files (PRD principle 6). */
export function FilesScreen() {
  const { snapshot } = useStore();
  const [note, setNote] = useState<string | null>(null);
  if (!snapshot) return null;

  const approved = snapshot.state.approvals.filter((a) => a.file);
  const open = (rel?: string) => backend.reveal(rel).catch((e: unknown) => setNote(e instanceof Error ? e.message : String(e)));
  const full = (rel: string) => `${snapshot.root.replace(/[\\/]+$/, "")}/${rel}`;

  const rows: Row[] = [
    { name: t("Company Brief"), where: t("Read by every agent"), rel: "company.md" },
    { name: t("Decisions"), where: t("Board"), rel: "board/decisions.md" },
    ...floors(snapshot)
      .filter((d) => d.id !== "board")
      .map((d) => ({ name: t("{floor} charter", { floor: t(d.name) }), where: t(d.name), rel: `departments/${d.id}/charter.md` })),
    ...approved.map((a) => ({ name: a.title, where: t(DEPARTMENTS[a.departmentId].name), rel: a.file as string })),
  ];

  // The same actions as the buttons in each row.
  const actions = (r: Row): MenuItem[] => [
    ...(backend.kind === "desktop" ? [{ label: t("Open"), run: () => void open(r.rel) }] : []),
    { label: t("Copy the path"), run: () => void copyText(full(r.rel)) },
  ];

  return (
    <div className="page page-wide">
      <PageHead
        title={t("Files")}
        lead={
          <>
            {t("Normal files in a normal folder. You can open them without Nexart HQ:")} <code className="path">{snapshot.root}</code>
          </>
        }
        actions={
          backend.kind === "desktop" && (
            <button className="btn btn-primary" onClick={() => open()}>
              {t("Open the folder")}
            </button>
          )
        }
      />

      {note && <Alert tone="error">{note}</Alert>}

      <div className="table-wrap card">
        <table className="table files">
          <thead>
            <tr>
              <th scope="col">{t("Name")}</th>
              <th scope="col">{t("Floor")}</th>
              <th scope="col">{t("Path")}</th>
              <th scope="col">
                <span className="sr-only">{t("Actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <FileRow key={r.rel} row={r} actions={actions(r)} />
            ))}
          </tbody>
        </table>
      </div>
      {approved.length === 0 && (
        <div className="section">
          <EmptyState icon={<Icon name="files" size={28} />} title={t("No approved work yet")} body={t("Approved work will be listed here, one file each.")} />
        </div>
      )}
    </div>
  );
}

function FileRow({ row, actions }: { row: Row; actions: MenuItem[] }) {
  const ctx = useContextMenu(() => actions, row.name);
  return (
    <tr {...ctx.bind} tabIndex={-1}>
      <td>{row.name}</td>
      <td className="muted">{row.where}</td>
      <td>
        <code className="path">{row.rel}</code>
      </td>
      <td className="table-actions">
        {actions.map((a) => (
          <button key={a.label} className="btn btn-ghost btn-small" onClick={a.run}>
            {a.label}
          </button>
        ))}
        {ctx.menu}
      </td>
    </tr>
  );
}
