import { DEPARTMENTS } from "../domain/departments";
import { useStore, waiting } from "../store";

function greeting(h: number) {
  if (h < 5) return "Working late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/** The morning brief (PRD 7.2, 15): what was done, what needs you, today's top three. */
export function TodayScreen() {
  const { snapshot, go, selectFloor } = useStore();
  if (!snapshot) return null;

  const dayAgo = Date.now() - 24 * 3600 * 1000;
  const done = snapshot.state.approvals.filter((a) => a.status === "approved" && (a.decidedAt ?? 0) > dayAgo);
  const needs = waiting(snapshot);
  const top = needs.slice(0, 3);
  const name = snapshot.state.profile.name || "your company";
  const now = new Date();

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="muted">{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="title page-title">
            {greeting(now.getHours())}. Here is {name} today.
          </h1>
        </div>
      </header>

      <div className="brief">
        <section className="card brief-col">
          <h2 className="section-h">Done in the last day</h2>
          {done.length ? (
            <ul className="plain">
              {done.map((a) => (
                <li key={a.id}>
                  ✓ {a.title} <span className="muted">· {DEPARTMENTS[a.departmentId].name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing finished yet. That's normal on day zero.</p>
          )}
        </section>

        <section className="card brief-col">
          <h2 className="section-h">Needs you</h2>
          {needs.length ? (
            <p>
              <span className="badge">{needs.length}</span> {needs.length === 1 ? "item is" : "items are"} waiting on your Approvals desk.
            </p>
          ) : (
            <p className="muted">Nothing. The desk is clear.</p>
          )}
        </section>

        <section className="card brief-col brief-top">
          <h2 className="section-h">Today's top three</h2>
          {top.length ? (
            <ol>
              {top.map((a) => (
                <li key={a.id}>
                  Check <strong>{a.title}</strong> <span className="muted">· {DEPARTMENTS[a.departmentId].name}</span>
                </li>
              ))}
            </ol>
          ) : (
            <ol>
              <li>Open the files your floors produced and fill in the [brackets].</li>
              <li>Step into a floor and read its charter.</li>
              <li>Ask your company for something with <kbd>Ctrl K</kbd>. With an AI provider connected, the right floor prepares it.</li>
            </ol>
          )}
          <div className="brief-actions">
            {top.length ? (
              <button className="btn btn-primary" onClick={() => go("approvals")}>
                Start with the first one
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => go("files")}>
                Open the files
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => selectFloor("ceo", true)}>
              Visit the CEO office
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
