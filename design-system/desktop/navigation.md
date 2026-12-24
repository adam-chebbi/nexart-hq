# Navigation

Four places, at most seven items plus Settings (PRD §9.3). Defined once in
[`src/screens/nav.ts`](../../src/screens/nav.ts) and drawn by
[`Shell.tsx`](../../src/screens/Shell.tsx).

| Place | Alt | Screens (place tabs) |
|---|---|---|
| Home | 1 | Today, Tower |
| Work | 2 | Inbox, Approvals, Social Desk, Find clients, Money |
| Company | 3 | Skills, Files, Connections |
| Settings | 4 | AI and preferences, Usage |

- **Sidebar** chooses the place. Its count adds up what waits inside.
- **Place tabs** choose the screen. Each place remembers its last screen, so
  Alt+2 returns where you were.
- **Tabs inside a screen** (`Tabs`) choose a view of the same thing (Invoices /
  Quotes / Company details). Never a third level.
- **Ctrl+K** opens the palette: every screen, every floor, every waiting draft,
  common jobs (New invoice, Reply to email, Plan next week's posts), print,
  shortcuts, and "Ask your company" for anything typed.
- **Home** opens on Tower for the first three days, then on Today.
- The status bar always shows what needs the owner next, with an Open button.
