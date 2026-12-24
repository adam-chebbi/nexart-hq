# Nexart HQ design kit

The interface should be calm and honest, and it should never make the owner guess. This page lists the parts every screen is built from and when to use each one. The code is in `src/ui/kit.tsx`, `src/ui/kit.css`, `src/ui/theme.css` and `src/ui/icons.tsx`.

## Principles

1. **One primary button per view.** It is the next step. Everything else is a normal or ghost button.
2. **Sunrise means "needs you".** The orange appears only on counts, the first item of the Do now list, waiting states and progress. Never use it for decoration.
3. **Say what will happen.** Before anything that is hard to undo, show the facts (to whom, how much, which number) in the confirm dialog.
4. **Nothing fake.** No invented numbers, no pretend activity. An empty list says what it is for and offers the one button that fills it.
5. **Plain words.** Short sentences. Unknowns go in `[brackets]`. Every string goes through `t()` and has a French entry; the i18n test fails otherwise.

## Tokens

| Token | Use |
|---|---|
| `--bg`, `--panel`, `--raised`, `--line` | Surfaces, from back to front, and borders |
| `--text`, `--muted` | Body text and secondary text. Both pass 4.5:1 on every surface. |
| `--sunrise` | Fills, borders and large titles only |
| `--sunrise-text` | Orange **text** (dark theme `#f0814d`, light theme `#b54a17`). Passes 4.5:1. |
| `--on-sunrise` | Text on a sunrise fill (night). White on the orange is only 3.1:1. |
| `--done`, `--blocked`, `--focus` | Success, danger and the keyboard focus ring |
| `--space-1…6` | 4, 8, 12, 16, 24 and 32 px. Use no other spacing. |
| `--text-xs…2xl` | 12, 13, 14, 16, 20 and 30 px |
| `--radius`, `--radius-lg` | 6 px for controls, 10 px for cards |
| `--font-ui`, `--font-title` | Inter for the interface, Fraunces for titles |

`src/ui/contrast.test.ts` reads these tokens from the CSS and fails if any text pair drops below WCAG AA.

## Parts

| Part | When |
|---|---|
| `PageHead` | The top of every screen: title, one-line purpose, actions on the right. |
| `Tabs` | Switching views inside one screen, and the place bar. Arrow keys, Home and End work. Pass `count` for waiting items. |
| `Count` | A number that needs the owner (`tone="needs"`) or a neutral total (`tone="quiet"`). |
| `FormGrid` + `Field` | Every form. Two columns, one on narrow windows. `hint` explains; `error` is announced to screen readers. |
| `EmptyState` | Any list that can be empty: what it is for, and the one button that fills it. |
| `Skeleton` | While loading from the network (Inbox, store, model lists). |
| `Live` | Announces "Sending…", "Saved" and similar messages to screen readers. |
| `confirmAction()` | Before sending, issuing, deleting, removing or restoring. Use `tone: "danger"` when it cannot be undone. Never use `window.confirm`. |
| `useFocusTrap()` | Every dialog: Tab stays inside, and focus returns where it was on close. |
| `Icon` | Lucide icons (ISC license) through one wrapper. Add new ones to `icons.tsx`. |

## Navigation: four places

| Place | Screens | Shortcut |
|---|---|---|
| Home | Today (the default after day 3), Tower | Alt+1 |
| Work | Inbox, Approvals, Social, Clients, Money | Alt+2 |
| Company | Skills, Files, Connections | Alt+3 |
| Settings | AI and preferences (AI, Plan, Language, Security, Updates), Usage | Alt+4 |

Ctrl+K opens everything: screens, floors, waiting items, and actions such as "New invoice" or "Reply to email". Alt+number returns to the last screen you used in that place.

## Checklist for a new screen

- [ ] Starts with `PageHead` and has exactly one primary button.
- [ ] Every list has an `EmptyState`; anything loaded from the network has a `Skeleton`.
- [ ] Risky actions go through `confirmAction` with the exact facts.
- [ ] Forms use `FormGrid` and `Field`.
- [ ] Every string uses `t()` and has a French entry (`pnpm test` checks this).
- [ ] It works with the keyboard alone, at 1280×720 and at 200% zoom.
- [ ] Orange is used only for what needs the owner.
