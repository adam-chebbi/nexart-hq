import type { Screen } from "../store";

/** The side menu, Alt+1..9 and Alt+0. Labels are translated where they are shown. */
export const NAV: { id: Screen; label: string; key: string }[] = [
  { id: "tower", label: "Tower", key: "1" },
  { id: "today", label: "Today", key: "2" },
  { id: "inbox", label: "Inbox", key: "3" },
  { id: "approvals", label: "Approvals", key: "4" },
  { id: "social", label: "Social Desk", key: "5" },
  { id: "clients", label: "Find clients", key: "6" },
  { id: "money", label: "Money", key: "7" },
  { id: "skills", label: "Skills", key: "8" },
  { id: "usage", label: "Usage", key: "" },
  { id: "files", label: "Files", key: "9" },
  { id: "settings", label: "Settings", key: "0" },
];
