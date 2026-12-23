import type { Screen } from "../store";

/** The side menu, Alt+1..9. Labels are translated where they are shown. */
export const NAV: { id: Screen; label: string; key: string }[] = [
  { id: "tower", label: "Tower", key: "1" },
  { id: "today", label: "Today", key: "2" },
  { id: "approvals", label: "Approvals", key: "3" },
  { id: "social", label: "Social Desk", key: "4" },
  { id: "clients", label: "Find clients", key: "5" },
  { id: "skills", label: "Skills", key: "6" },
  { id: "usage", label: "Usage", key: "7" },
  { id: "files", label: "Files", key: "8" },
  { id: "settings", label: "Settings", key: "9" },
];
