# Window management

Defined in [`src-tauri/tauri.conf.json`](../../src-tauri/tauri.conf.json):
1280 × 800 by default, minimum **960 × 620**, centered, background night
`#0F1724` so there is no white flash on start.

## Three window sizes

| Size | Width | What changes ([`layout.css`](../../src/design/layout.css)) |
|---|---|---|
| Small | 960–1099 | Sidebar folds to icons by itself; page padding 20; the "HQ" tag hides; split views and form grids go to one column when the content is narrow |
| Standard | 1100–1679 | Full sidebar; reading pages capped at `--content-max` 1040 |
| Large | ≥ 1680 | Wide pages (`.page-wide`: Money, Inbox, Clients, Social, Files) grow to 1480 |

Reading pages (Settings, Today, Approvals) keep a readable line length even on
large monitors; the space is not filled with decoration.

## Chrome

The app frame never scrolls. Only `.page` (and the tower rail) scroll inside it:

```
┌ top bar 52 ─ brand · company ▾ · Ask (Ctrl K) · Stop AI · view · FR · theme ┐
│ sidebar 192/56 │ place tabs 44                                               │
│ Home           │ ┌ page (scrolls) ───────────────────────────────────────┐   │
│ Work      (4)  │ │ title · lead                         [main action]    │   │
│ Company        │ │ …                                                     │   │
│ Settings       │ └───────────────────────────────────────────────────────┘   │
└ status bar 40 ─ ● 4 things need you · CEO office: first-week plan [Open] ────┘
```

## Sidebar

- Ctrl+B or the button at its foot folds it to icons; the choice is kept
  (`localStorage`, wrapped in try/catch).
- With no choice saved, it folds by itself below 1100px and unfolds above.
- Folded items keep their count badge, their name for screen readers and a tooltip.
