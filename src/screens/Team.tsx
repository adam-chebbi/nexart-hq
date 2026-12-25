// PRD D9: real teammates on their own computer. There is no server: the
// company folder lives in a folder a sync service shares (OneDrive, Dropbox,
// Google Drive, Syncthing). Each computer names its person, writes its own
// activity log, and picks up the others' changes within a few seconds.

import { useEffect, useState } from "react";
import { backend } from "../backend";
import { useStore } from "../store";
import { Alert, Field } from "../design/kit";
import { t } from "../i18n";

const EVERY_MS = 4000;

/** Reloads the company when a teammate's computer changed it. */
export function useTeamSync() {
  const stamp = useStore((s) => s.snapshot?.stamp ?? null);
  useEffect(() => {
    if (!stamp) return;
    let busy = false;
    const timer = window.setInterval(async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const now = await backend.companyStamp();
        const shown = useStore.getState().snapshot;
        if (now && shown && now !== shown.stamp) {
          const fresh = await backend.load();
          if (fresh) useStore.setState({ snapshot: fresh });
        }
      } catch {
        /* a locked or closed company is handled by the screens */
      } finally {
        busy = false;
      }
    }, EVERY_MS);
    return () => window.clearInterval(timer);
  }, [stamp]);
}

/** Shown when a sync service kept two versions of the company records. */
export function ConflictBanner() {
  const snapshot = useStore((s) => s.snapshot);
  const files = snapshot?.conflicts ?? [];
  if (!snapshot || !files.length) return null;
  return (
    <div className="team-conflict">
      <Alert
        tone="warning"
        title={t("Two computers saved the company at the same time")}
        action={
          <button className="btn btn-small" onClick={() => backend.reveal(".nexart").catch(() => undefined)}>
            {t("Show the files")}
          </button>
        }
      >
        <p className="small">{t("Your sync service kept a second copy: {files}. The app uses state.json. Look at the copy, redo anything that is missing from it here, then delete the copy.", { files: files.join(", ") })}</p>
      </Alert>
    </div>
  );
}

/** People → Teammates: who works at this computer, and how to share. */
export function TeamPanel() {
  const snapshot = useStore((s) => s.snapshot);
  const [seat, setSeat] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [folder, setFolder] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    backend
      .seatGet()
      .then((s) => {
        setSeat(s ?? "");
        setSaved(s ?? "");
      })
      .catch(() => setSaved(""));
  }, []);

  const saveSeat = async () => {
    setError(null);
    try {
      const snap = await backend.seatSet(seat);
      if (snap) useStore.setState({ snapshot: snap });
      setSaved(seat.trim());
      setNote(seat.trim() ? t("Saved. Your work is now signed {name}.", { name: seat.trim() }) : t("Names are off on this computer."));
    } catch (e) {
      setError(t(String(e instanceof Error ? e.message : e)));
    }
  };

  const openShared = async () => {
    setError(null);
    try {
      const snap = await backend.companyOpenFolder(folder);
      if (snap) {
        useStore.setState({ snapshot: snap });
        setNote(t("Opened. Changes from your teammates appear here within a few seconds."));
        setFolder("");
      }
    } catch (e) {
      setError(t(String(e instanceof Error ? e.message : e)));
    }
  };

  const by = (snapshot?.events ?? []).map((e) => e.by).filter((b): b is string => !!b);
  const seats = [...new Set(by)];

  return (
    <section className="card team-panel">
      <h3 className="section-h">{t("Work together")}</h3>
      <p className="small muted">{t("There is no Nexart server. To share a company, keep its folder in a folder your sync service shares (OneDrive, Dropbox, Google Drive or Syncthing), and open it on each computer.")}</p>

      <div className="team-row">
        <Field label={t("Your name on this computer")}>
          <input value={seat} maxLength={40} onChange={(e) => setSeat(e.target.value)} placeholder={t("For example: Amira")} />
        </Field>
        <button className="btn" disabled={saved === null || seat.trim() === saved} onClick={saveSeat}>
          {t("Save")}
        </button>
      </div>
      <p className="field-hint team-hint">{t("Shown next to what you approve and do. Leave it empty if you work alone.")}</p>

      {seats.length > 0 && <p className="small">{t("People who worked here: {names}", { names: seats.join(", ") })}</p>}

      <details className="team-how">
        <summary>{t("How to share this company")}</summary>
        <ol className="small">
          <li>{t("Close Nexart HQ, then move this folder into your shared folder:")} <code>{snapshot?.root}</code></li>
          <li>{t("Open Nexart HQ again and paste the new place below.")}</li>
          <li>{t("On your teammate's computer, wait for the folder to sync, then paste the same place below.")}</li>
          <li>{t("If the company has a password, give it to your teammate yourself. It is never synced.")}</li>
        </ol>
        <p className="small muted">{t("Each computer writes its own activity log, so they never write over each other. If both change the same item at the same moment, your sync service may keep a second copy and the app will tell you.")}</p>
      </details>

      <div className="team-row">
        <Field label={t("Open a shared company")}>
          <input value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={t("For example: OneDrive/Nexart/Lumina")} />
        </Field>
        <button className="btn" disabled={!folder.trim()} onClick={openShared}>
          {t("Open")}
        </button>
      </div>
      <p className="field-hint team-hint">{t("The folder that contains company.md.")}</p>

      {note && !error && <p className="small ok" role="status">{note}</p>}
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}
