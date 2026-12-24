import type { Screen } from "../store";
import type { IconName } from "../design/icons";

// Four places instead of eleven screens (PRODUCT-REVIEW §2.1): the owner
// learns where to go, not a list of features. Labels are translated where shown.

export type Place = "home" | "work" | "company" | "settings";

export const PLACES: { id: Place; label: string; key: string; icon: IconName; screens: Screen[] }[] = [
  { id: "home", label: "Home", key: "1", icon: "home", screens: ["today", "tower"] },
  { id: "work", label: "Work", key: "2", icon: "work", screens: ["inbox", "approvals", "tasks", "social", "clients", "money"] },
  { id: "company", label: "Company", key: "3", icon: "company", screens: ["people", "skills", "files", "connections"] },
  { id: "settings", label: "Settings", key: "4", icon: "settings", screens: ["settings", "usage"] },
];

/** Every screen, for tabs and the Ctrl+K palette. */
export const NAV: { id: Screen; label: string; icon: IconName }[] = [
  { id: "today", label: "Today", icon: "today" },
  { id: "tower", label: "Tower", icon: "tower" },
  { id: "inbox", label: "Inbox", icon: "inbox" },
  { id: "approvals", label: "Approvals", icon: "approvals" },
  { id: "tasks", label: "Tasks", icon: "work" },
  { id: "social", label: "Social Desk", icon: "social" },
  { id: "clients", label: "Find clients", icon: "clients" },
  { id: "money", label: "Money", icon: "money" },
  { id: "people", label: "People", icon: "clients" },
  { id: "skills", label: "Skills", icon: "skills" },
  { id: "files", label: "Files", icon: "files" },
  { id: "connections", label: "Connections", icon: "connections" },
  { id: "settings", label: "AI and preferences", icon: "settings" },
  { id: "usage", label: "Usage", icon: "usage" },
];

export function placeOf(screen: Screen): Place {
  return PLACES.find((p) => p.screens.includes(screen))?.id ?? "home";
}

const DAY = 864e5;

/**
 * Where the app opens: the Tower in the first days (the wow), then Today
 * (the habit).
 */
export function homeScreen(firstEventAt: number | null, now = Date.now()): Screen {
  if (firstEventAt == null) return "tower";
  return now - firstEventAt > 3 * DAY ? "today" : "tower";
}
