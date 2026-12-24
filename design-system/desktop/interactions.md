# Interactions

## Keyboard

The list the app shows with `?` or F1 lives in
[`src/screens/shortcuts.ts`](../../src/screens/shortcuts.ts); keep both in step.

| Keys | Action |
|---|---|
| Ctrl K | Ask your company, or jump anywhere |
| Alt 1–4 | Home, Work, Company, Settings |
| Ctrl B | Fold or show the sidebar |
| Ctrl Shift S | Stop all AI work now (emergency stop, PRD X4) |
| Ctrl P | Print this page |
| ? / F1 | Shortcuts |
| ↑ ↓, Home, End | Move in a list or menu |
| ← → | Move between tabs; previous/next in review mode |
| Enter / Esc | Run / close |
| Shift F10, Menu key | Row actions (the context menu) |
| A / E / R, J / K | Approve, edit, reject, move on the Approvals desk |

## Context menus

`useContextMenu(items, label)` from [`kit.tsx`](../../src/design/kit.tsx) gives
a row or card a right-click menu and the Shift+F10 equivalent. **It only repeats
actions already visible on that row** (PRD §9.3). Used on Approvals cards
(Approve, Edit, Reject, Copy the text) and Files rows (Open, Copy the path).

## Confirming and undoing

- Reversible actions just happen and, where useful, offer Undo in a `toast()`.
- Irreversible or outward actions (send, issue an invoice, delete, disconnect,
  restore a backup) go through `confirmAction()`: a title, what will happen, the
  exact facts (to, amount, number), and a button named after the action.
  Destructive ones use `tone: "danger"`.

## Feedback timing

| What | Where |
|---|---|
| Saved, copied, done | `toast(…, "success")`, leaves after 4s |
| Failed | Inline `Alert tone="error"` next to the action; or the error toast, which stays until dismissed |
| Working | Button `is-loading` / `Skeleton` / `Live` text |
| Needs the owner | Count badge, status bar, Do now |

## Motion

120–240 ms, `--ease-enter` for arrivals. Dialogs pop in, drawers slide in,
toasts pop in, nothing loops except loading shimmer. Reduced motion removes it.
