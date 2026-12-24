# Architecture

```
src/design/                 the design system (shared by every screen)
  index.css                 imports the four layers, in order
  tokens.css                1 values: color, type, space, radius, motion, layout, both themes
  base.css                  2 elements: reset, text, focus, form controls, utilities, print
  components.css            3 classes: .btn .card .alert .pill .badge .field .kit-tabs .table .menu .modal .toast .progress .stat .chart …
  layout.css                4 the shell (top bar, sidebar, place tabs, status bar) and page templates, window sizes
  kit.tsx                   React: PageHead Tabs Count Field FormGrid EmptyState Skeleton Live Alert Pill Progress Stat
                            Modal confirmAction/ConfirmHost Menu useContextMenu toast/ToastHost copyText useFocusTrap
  icons.tsx                 Icon + ICONS map (Lucide)
  chart.tsx                 BarChart
  contrast.test.ts          AA test over tokens.css
src/screens/screens.css     imports each screen's own stylesheet (screen-only layout)
src/screens/*.css           tower, today, approvals, ask, inbox, social, money, connections, skills, settings, onboarding
src/main.tsx                imports design/index.css, then screens/screens.css
```

## Layer rules

- A layer may use the ones above it, never below. Tokens use nothing; screens use everything.
- **Screen CSS** holds layout that belongs to one screen (`.do-item`, `.rail`,
  `.money-lines`). It may not restyle a shared class (`.btn`, `.card`…) and may
  not contain raw colors, px font sizes or off-grid spacing.
- A pattern used by two screens moves into `components.css` (and, if it has
  behavior, into `kit.tsx`).

## What changed in 2.1 (the migration)

| Before | After |
|---|---|
| `ui/theme.css` + `ui/kit.css` + rules leaking from screen files | One `src/design/` system in four layers |
| 2,547 CSS lines, 19 font sizes, 7 radii, hex colors in 4 places | Tokens only; 8 sizes, 5 radii, no raw colors in screens |
| Screen CSS imported from other screens (Inbox imported social.css and money.css) | Each screen file imported once, from `screens.css` |
| `panel-warn`, `cost`, `free-badge`, `state-pill`, `ok-pill`, `doc-status`, `.tabs`, `money-grid`, `update-popup`, `modal-back`, `palette-backdrop`, `shell.css` | `Alert`, `Pill`, `Tabs`, `form-grid`, `popover-notice`, `overlay`, `layout.css` + `tower/today/approvals/ask.css` |
| Fixed sidebar | Collapsible (Ctrl+B, auto below 1100px) |
| `window.confirm` (done in 2.1 kit) | `confirmAction` |
| No context menus, no shortcuts list, no print styles, no toasts | `useContextMenu`, `?` dialog, `@media print`, `toast()` |

The migration was scripted: duplicated selectors were removed from screen
files, then every declaration was rewritten onto tokens and logical properties.
