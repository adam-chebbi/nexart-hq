// The app as a daily companion (STRATEGY §2.7): a tray icon, a morning
// brief at the time the owner chooses, and "keep running when closed" so the
// brief can arrive. All local; nothing is sent anywhere.

import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { backend } from "../backend";
import { t, tn } from "../i18n";
import { useStore, waiting } from "../store";
import { warnings } from "../domain/finance";

export interface CompanionPrefs {
  brief: boolean;
  /** "HH:MM", local time. */
  time: string;
  keepInTray: boolean;
  /** Ctrl+Shift+Space (Cmd on a Mac) opens "Ask your company" from anywhere. */
  shortcut: boolean;
}

const KEY = "nexart-hq:companion";
const SENT = "nexart-hq:brief-sent";
const DEFAULTS: CompanionPrefs = { brief: true, time: "08:30", keepInTray: true, shortcut: true };

export function getPrefs(): CompanionPrefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<CompanionPrefs>) };
  } catch {
    return DEFAULTS;
  }
}

/** Saves the choices; resolves to an error message if the shortcut could not be set. */
export function setPrefs(prefs: CompanionPrefs): Promise<string | null> {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* not remembered */
  }
  return applyTray(prefs);
}

async function applyTray(prefs: CompanionPrefs): Promise<string | null> {
  if (backend.kind !== "desktop") return null;
  await invoke("tray_set", { keep: prefs.keepInTray, labels: [t("Open Nexart HQ"), t("Stop all AI work"), t("Quit")] }).catch(() => undefined);
  return invoke("shortcut_set", { enabled: prefs.shortcut }).then(
    () => null,
    (e: unknown) => t(String(e)),
  );
}

export async function notify(title: string, body: string): Promise<boolean> {
  if (backend.kind !== "desktop") return false;
  const n = await import("@tauri-apps/plugin-notification");
  let ok = await n.isPermissionGranted();
  if (!ok) ok = (await n.requestPermission()) === "granted";
  if (ok) n.sendNotification({ title, body });
  return ok;
}

const today = () => new Date().toDateString();

/** Whether the brief is due now: after the chosen time, once a day. */
export function briefDue(prefs: CompanionPrefs, now: Date, lastSent: string | null): boolean {
  if (!prefs.brief || lastSent === now.toDateString()) return false;
  const [h, m] = prefs.time.split(":").map(Number);
  return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
}

/** Runs while a company is open. */
export function useCompanion() {
  const stopAi = useStore((s) => s.stopAi);
  useEffect(() => {
    if (backend.kind !== "desktop") return;
    void applyTray(getPrefs());
    const off = listen("tray-stop-ai", () => void stopAi());
    // The global shortcut: the window is already brought forward by the core.
    const offAsk = listen("global-ask", () => {
      const { ask, openAsk } = useStore.getState();
      if (!ask) openAsk({ text: "", departmentId: null });
    });

    const tick = () => {
      let last: string | null = null;
      try {
        last = localStorage.getItem(SENT);
      } catch {
        /* storage blocked */
      }
      const snapshot = useStore.getState().snapshot;
      if (!snapshot || !briefDue(getPrefs(), new Date(), last)) return;
      const n = waiting(snapshot).length;
      const heads = warnings(snapshot).length;
      const name = snapshot.state.profile.name || t("My Company");
      void notify(
        t("Here is {name} today.", { name }),
        [
          n ? tn(n, "{n} thing needs you. Open the Approvals desk to clear it in two minutes.", "{n} things need you. Open the Approvals desk to clear them in two minutes.") : t("The desk is clear. Ask your company for the next step."),
          heads ? tn(heads, "{n} heads-up on Today (a late invoice, a silent client or a missed post).", "{n} heads-ups on Today (late invoices, silent clients or missed posts).") : "",
        ]
          .filter(Boolean)
          .join(" "),
      ).then((sent) => {
        if (!sent) return;
        try {
          localStorage.setItem(SENT, today());
        } catch {
          /* may send again tomorrow */
        }
      });
    };
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => {
      window.clearInterval(id);
      void off.then((f) => f());
      void offAsk.then((f) => f());
    };
  }, [stopAi]);
}
