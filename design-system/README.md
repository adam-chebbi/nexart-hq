# Nexart HQ design system

The rules, tokens and parts every Nexart HQ screen is built from. This folder
explains them; the code in [`src/design/`](../src/design/) implements them. If
the two disagree, the code is right and this folder has a bug.

## What is where

| You need | Read | Code |
|---|---|---|
| Why the app looks the way it does | [design-philosophy.md](design-philosophy.md) | |
| A color, size, space, radius, shadow, z-index | [design-tokens.md](design-tokens.md) | [`tokens.css`](../src/design/tokens.css) |
| Text styles, focus, form controls, print | [foundations/](foundations/) | [`base.css`](../src/design/base.css) |
| A button, dialog, table, menu, toast, chart | [components/](components/) | [`components.css`](../src/design/components.css), [`kit.tsx`](../src/design/kit.tsx), [`chart.tsx`](../src/design/chart.tsx) |
| The window, sidebar, page templates | [desktop/](desktop/), [layouts/](layouts/) | [`layout.css`](../src/design/layout.css), [`Shell.tsx`](../src/screens/Shell.tsx) |
| Light and dark | [themes/](themes/) | `tokens.css`, [`brand.tsx`](../src/ui/brand.tsx) |
| How to add a screen or a component | [implementation/](implementation/) | |

## The short version

- One main button per screen. Sunrise orange (`--color-accent`) means **"this
  needs you"** and nothing else.
- Every value comes from a token. No hex, no px font sizes, no ad-hoc spacing
  in screen CSS.
- One component per job: `Alert` for messages, `Pill` for a status word,
  `Count` for a number, `Modal` for a dialog, `Menu` for a list of actions,
  `toast()` for a passing note, `Tabs` for views of one thing.
- Everything works with the keyboard. Right-click only repeats buttons that are
  already visible.
- Text passes WCAG AA in both themes. [`contrast.test.ts`](../src/design/contrast.test.ts)
  fails the build when a token change breaks that.

## Checks that keep it honest

| Check | Command |
|---|---|
| Contrast of every text token on every surface, both themes | `pnpm test` (`src/design/contrast.test.ts`) |
| Every interface string has French | `pnpm test` (`src/i18n/i18n.test.ts`) |
| Types | `pnpm check` |
| Review a screen | [implementation/quality-checklist.md](implementation/quality-checklist.md) |
