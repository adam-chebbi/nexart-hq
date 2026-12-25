import { useState } from "react";
import { KINDS, STATE_LABEL, STATE_TONE } from "./labels";
import { backend } from "../backend";
import { TRUST_NAMES } from "../domain/departments";
import type { Person, PersonKind } from "../domain/types";
import { agentState, floors, useStore } from "../store";
import { EmptyState, Field, FormGrid, Icon, Modal, PageHead, Pill, Tabs, confirmAction } from "../design/kit";
import { t } from "../i18n";
import { TeamPanel } from "./Team";

type Tab = "agents" | PersonKind;

const blank = (kind: PersonKind): Person => ({ id: "", name: "", kind, role: "", email: null, phone: null, notes: "", createdAt: 0 });

/** PRD 9.2 People: the agents, real teammates, clients and suppliers. Main action: Add. */
export function PeopleScreen() {
  const { snapshot, selectFloor, working, blocked } = useStore();
  const [tab, setTab] = useState<Tab>("agents");
  const [editing, setEditing] = useState<Person | null>(null);
  if (!snapshot) return null;
  const people = snapshot.state.people ?? [];
  const kind: PersonKind = tab === "agents" ? "teammate" : tab;
  const shown = people.filter((p) => p.kind === tab).sort((a, b) => a.name.localeCompare(b.name));
  const leads = tab === "client" ? (snapshot.state.leads ?? []).length : 0;

  return (
    <div className="page people">
      <PageHead
        title={t("People")}
        lead={t("Your agents and the real people around the company. Stored in the company folder, nowhere else.")}
        actions={
          <button className="btn btn-primary" onClick={() => setEditing(blank(kind))}>
            {t("Add")}
          </button>
        }
      />
      <Tabs<Tab>
        label={t("People")}
        value={tab}
        onChange={setTab}
        items={[{ id: "agents" as Tab, label: t("Agents") }, ...KINDS.map((k) => ({ id: k.id as Tab, label: t(k.label), count: people.filter((p) => p.kind === k.id).length }))]}
      />
      {tab === "teammate" && <TeamPanel />}
      {tab === "agents" ? (
        <ul className="plain people-list">
          {floors(snapshot).map((f) => (
            <li key={f.id} className="card person">
              <div>
                <strong>{t(f.lead)}</strong> <span className="muted">· {t(f.name)}</span>
                <p className="muted small">
                  {f.id === "board" ? t("You decide here.") : t("Level {n}, {name}", { n: f.trust ?? 1, name: t(TRUST_NAMES[f.trust ?? 1]) })} · {(snapshot.memory?.[f.id] ?? []).length} {t("memory lines")}
                </p>
              </div>
              <Pill tone={STATE_TONE[agentState(snapshot, f.id, working, blocked)]}>{t(STATE_LABEL[agentState(snapshot, f.id, working, blocked)])}</Pill>
              <button className="btn btn-small" onClick={() => selectFloor(f.id, true)}>
                {t("Visit")}
              </button>
            </li>
          ))}
        </ul>
      ) : shown.length ? (
        <ul className="plain people-list">
          {shown.map((p) => (
            <li key={p.id} className="card person">
              <div>
                <button className="link" onClick={() => setEditing(p)}>
                  <strong>{p.name}</strong>
                </button>
                {p.role && <span className="muted"> · {p.role}</span>}
                <p className="muted small">{[p.email, p.phone].filter(Boolean).join(" · ") || t("No contact details yet.")}</p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={<Icon name="clients" size={24} />}
          title={t("Nobody here yet.")}
          body={leads ? t("Potential clients you found are in Find clients. Add the ones you work with here.") : t("Add the people you work with, so your floors can prepare work for them.")}
          action={
            <button className="btn btn-small" onClick={() => setEditing(blank(kind))}>
              {t("Add")}
            </button>
          }
        />
      )}
      {editing && <PersonEditor person={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function PersonEditor({ person, onClose }: { person: Person; onClose(): void }) {
  const { apply } = useStore();
  const [x, setX] = useState(person);
  const set = (p: Partial<Person>) => setX({ ...x, ...p });
  return (
    <Modal
      title={person.id ? x.name || t("Contact") : t("Add someone")}
      onClose={onClose}
      foot={
        <>
          {person.id && (
            <button
              className="btn btn-ghost"
              onClick={async () => {
                if (await confirmAction({ title: t("Remove {name}?", { name: person.name }), confirm: t("Remove"), tone: "danger" })) {
                  onClose();
                  void apply(() => backend.personDelete(person.id));
                }
              }}
            >
              {t("Remove")}
            </button>
          )}
          <button
            className="btn btn-primary"
            disabled={!x.name.trim()}
            onClick={async () => {
              if (await apply(() => backend.personSave(x))) onClose();
            }}
          >
            {t("Save")}
          </button>
        </>
      }
    >
      <FormGrid>
        <Field label={t("Name")}>
          <input autoFocus value={x.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        <Field label={t("Kind")}>
          <select value={x.kind} onChange={(e) => set({ kind: e.target.value as PersonKind })}>
            {KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {t(k.label)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("Role or company")}>
          <input value={x.role} onChange={(e) => set({ role: e.target.value })} />
        </Field>
        <Field label={t("Email")}>
          <input type="email" value={x.email ?? ""} onChange={(e) => set({ email: e.target.value || null })} />
        </Field>
        <Field label={t("Phone")}>
          <input value={x.phone ?? ""} onChange={(e) => set({ phone: e.target.value || null })} />
        </Field>
        <Field label={t("Notes")} wide hint={t("Personal data: floors never share it without your approval.")}>
          <textarea rows={3} value={x.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
      </FormGrid>
    </Modal>
  );
}
