import { useCallback, useEffect, useRef, useState } from "react";
import { backend } from "../backend";
import type { UpdateInfo } from "../domain/types";
import { t } from "../i18n";

// Automatic updates (PRD X7). The app checks shortly after it starts and then
// every few hours. With "Install updates automatically" on (the default), a
// found update installs after a short countdown the person can cancel. With
// it off, a popup asks first. Either way the core checks the signature.

const KEY = "nexart-hq:auto-update";
const FIRST_CHECK_MS = 8_000;
const EVERY_MS = 4 * 60 * 60 * 1000;
const COUNTDOWN_S = 15;

export function getAutoUpdate(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setAutoUpdate(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* not remembered, the default stays on */
  }
}

type View = { kind: "ask" | "countdown"; info: UpdateInfo; left: number } | { kind: "installing"; info: UpdateInfo } | { kind: "error"; info: UpdateInfo; error: string };

export function UpdatePopup() {
  const [view, setView] = useState<View | null>(null);
  const skipped = useRef<string | null>(null);

  const install = useCallback((info: UpdateInfo) => {
    setView({ kind: "installing", info });
    backend.updateInstall().catch((e: unknown) => setView({ kind: "error", info, error: t(e instanceof Error ? e.message : String(e)) }));
  }, []);

  useEffect(() => {
    if (backend.kind !== "desktop") return;
    let alive = true;
    const check = () =>
      backend.updateCheck().then(
        (info) => {
          if (!alive || !info || info.version === skipped.current) return;
          setView((v) => v ?? { kind: getAutoUpdate() ? "countdown" : "ask", info, left: COUNTDOWN_S });
        },
        () => {
          /* offline or updates not set up: try again later, quietly */
        },
      );
    const first = window.setTimeout(check, FIRST_CHECK_MS);
    const every = window.setInterval(check, EVERY_MS);
    return () => {
      alive = false;
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, []);

  useEffect(() => {
    if (view?.kind !== "countdown") return;
    if (view.left <= 0) {
      install(view.info);
      return;
    }
    const id = window.setTimeout(() => setView({ ...view, left: view.left - 1 }), 1000);
    return () => window.clearTimeout(id);
  }, [view, install]);

  if (!view) return null;
  const later = () => {
    skipped.current = view.info.version;
    setView(null);
  };
  const { info } = view;

  return (
    <div className="popover-notice update-popup" role="alertdialog" aria-live="polite" aria-labelledby="update-title">
      <h2 id="update-title" className="title">{t("New version: {v}", { v: info.version })}</h2>
      <p className="muted small">{t("You have {c}. The update is signed and checked before it is installed. Your company files are not touched.", { c: info.current })}</p>
      {info.notes && <p className="small update-notes">{info.notes.slice(0, 400)}</p>}
      {view.kind === "countdown" && <p className="small">{t("Installing in {n} s. The app restarts by itself.", { n: view.left })}</p>}
      {view.kind === "installing" && <p className="small">{t("Downloading and checking the signature…")}</p>}
      {view.kind === "error" && <p className="small error" role="alert">{view.error}</p>}
      <div className="modal-foot">
        {view.kind !== "installing" && (
          <>
            <button className="btn btn-small" onClick={later}>
              {view.kind === "countdown" ? t("Not now") : t("Later")}
            </button>
            <button className="btn btn-primary btn-small" onClick={() => install(info)}>
              {view.kind === "error" ? t("Try again") : t("Install and restart")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
