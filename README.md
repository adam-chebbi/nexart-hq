# Nexart HQ

Your whole company, on your desktop, from day zero.

Nexart HQ is a desktop app that gives a founder a company of AI agents. The
user describes the business in one sentence, Nexart HQ opens the right
departments as floors of a building, and every piece of work waits for the
user's approval. Data stays on the computer as normal files.

The product is specified in [`../DAYZERO-PRD.md`](../DAYZERO-PRD.md). That
document was written under the working name DAYZERO; the product is now
**Nexart HQ**, which settles decision 1 in its section 21.

## Status: Phase 1 foundation

What works now, with no AI model and no internet:

| Area | PRD | State |
|---|---|---|
| Onboarding panel: one question at a time, live "What I understood" card, adaptive questions, skip anything, progress kept on close, demo company | 7.1, 7.6 (N1–N8, N11 partly) | Working |
| Company Brief written to `company.md` | 7.6, 13.4 method 2 | Working |
| First-week plan plus three pieces of real work, from templates | 7.1 step 6 | Working |
| The Tower: 3D building, drag to turn, scroll to ride, click to step in, Esc to step out, floor rail with badges, agent state markers, building rises at opening | 8.5 T1–T4, T6 | Working |
| Simple view (2D) with the same functions, chosen automatically without WebGL | T8 | Working |
| Approvals desk: what, who, why, exact content, cost, undo; approve, edit, reject; keyboard A/E/R/J/K | 14.3, 7.2 | Working |
| Today: morning brief | 7.2, 15 | Working (on screen, no notification yet) |
| Files: company folder of plain Markdown files | 16.3, principle 6 | Working |
| Append-only event log in `.nexart/events.jsonl` | X5, T7 | Working |
| `Ctrl+K` palette: jump to screens, floors and approvals | 9.3 | Working (no free-text asking yet) |
| Light and dark theme from the brand colors | 9.4 | Working |

Not built yet, in rough order: built-in AI (llama.cpp) and the model download,
CEO delegation and handoffs, adding floors, Skill Store, Token Saver
accounting, Social Desk, client search, French interface, backups, and
encryption. The interface says so where a user would look for them, and the
Tower never shows an agent as "working" until a real engine runs tasks.

## Brand

The logo and wordmark are read straight from [`../brand`](../brand) through the
`@brand` import alias in `vite.config.ts`, so that folder is the single source
of truth. The app icons in `src-tauri/icons` were generated from
`brand/mark-dark.svg`; after changing the mark, run:

```sh
pnpm tauri icon ../brand/mark-dark.svg
```

Colors (`src/ui/theme.css`): night `#0F1724`, dawn `#F3F6F7`, sunrise
`#EC6B2D`. Sunrise is used only for "needs you".

## Develop

Needs Node 20+, pnpm, and Rust (stable) with the Tauri 2 prerequisites.

```sh
pnpm install
pnpm tauri dev      # the desktop app
pnpm dev            # the interface alone in a browser, with a local stand-in for the Rust core
pnpm test           # interface rules (Vitest)
pnpm check          # TypeScript
cd src-tauri && cargo test   # company folder, event log, approvals
```

The browser mode keeps its data in `localStorage` and cannot open folders. Use
it for interface work only.

## Where things are

```
src/
  domain/        rules with no UI: departments, onboarding question tree, packs, starter work
  backend/       one door to the data: Tauri commands, or the browser stand-in
  store.ts       app state; agent states are derived from real data only
  screens/       Onboarding, Shell (top bar, menu, status, Ctrl+K), Tower, Approvals, Today, Files
  tower/         the 3D scene (Three.js via React Three Fiber), loaded on demand
  ui/            theme tokens, logo, Markdown reader
src-tauri/src/
  workspace.rs   the company folder: state, event log, the only place approvals change
  lib.rs         Tauri commands
```

A company lives in `Documents/Nexart HQ/<Company name>/`:

```
company.md                 Company Brief, read by every agent
board/decisions.md         every approval and rejection
departments/<id>/charter.md
departments/<id>/work/     approved results, one file each
.nexart/state.json         profile, departments, approvals
.nexart/events.jsonl       append-only event log
```

"Start another company" in the company menu only closes the company in the
app. Its folder is never deleted.

## Design rules this code keeps

- **No fake activity.** Lights and markers in the Tower come from the approvals
  and the event log. Nothing animates without a real event behind it.
- **The human is the boss.** Approval status changes only through
  `Workspace::decide` in Rust.
- **No invented facts.** Templates leave anything unknown as `[brackets]`; the
  price worksheet labels its example as an example.
- **Text is data.** Drafts are rendered by a small Markdown reader that builds
  React elements and never injects HTML.
