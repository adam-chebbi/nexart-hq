// Every keyboard shortcut, shown by the ? dialog (Shell.tsx). Keep it in step with
// design-system/desktop/interactions.md. Texts are English keys for t().

export const SHORTCUTS: { group: string; keys: [string, string][] }[] = [
  {
    group: "Everywhere",
    keys: [
      ["Ctrl K", "Ask your company, or jump anywhere"],
      ["Alt 1 – 4", "Home, Work, Company, Settings"],
      ["Ctrl B", "Fold or show the menu"],
      ["Ctrl Shift S", "Stop all AI work now"],
      ["Ctrl P", "Print this page"],
      ["? or F1", "This list"],
    ],
  },
  {
    group: "Lists and dialogs",
    keys: [
      ["↑ ↓", "Move in a list or menu"],
      ["← →", "Move between tabs"],
      ["Enter", "Open or run"],
      ["Esc", "Close"],
      ["Shift F10", "Actions for the selected row"],
    ],
  },
  {
    group: "Approvals review",
    keys: [
      ["← →", "Previous, next"],
      ["Esc", "Leave review mode"],
    ],
  },
];
