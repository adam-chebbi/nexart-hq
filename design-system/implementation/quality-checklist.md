# Quality checklist

Run for every new or changed screen. Automated checks first:

- [ ] `pnpm check` (types) is clean
- [ ] `pnpm test` passes (contrast, French strings, domain tests)
- [ ] No raw colors, px font sizes or `left/right` in screen CSS
      (`grep -nE "#[0-9a-f]{3,6}|font-size: [0-9]|(^|[^-])(left|right):" src/screens/*.css`)

Then by hand, in the built app (`pnpm build` + `pnpm preview`, or the desktop app):

**Structure**
- [ ] One `btn-primary` on the screen
- [ ] Title and one-line lead in `PageHead`; an empty state with a first step
- [ ] Sunrise only on things that need the owner

**Both themes, three sizes**
- [ ] Dark and light: nothing unreadable, no hard-coded color left
- [ ] 960 × 620: sidebar folded, nothing cut off, top bar tools visible
- [ ] 1280 × 800 and ≥ 1680 wide: reading pages keep their width, tables use the wide template

**Keyboard only**
- [ ] Tab reaches everything in order, focus is always visible
- [ ] Esc closes what opened; focus returns
- [ ] Shift+F10 on a row opens the same actions as its buttons

**States**
- [ ] Loading, empty, error and success each look intended
- [ ] Errors say what happened, what is safe, what to do
- [ ] Hard-to-undo actions confirm with the exact facts

**Language**
- [ ] Switch to FR: no English left, nothing overflows

## Last full audit (2.1.0)

Screens walked in both themes at 1280 × 800, 960 × 620 and 1720 × 1050: Today,
Tower, Inbox, Approvals (+ context menu, review mode), Social, Find clients,
Money (+ chart, confirm), Skills, Files, Connections, Settings, Usage,
shortcuts dialog, palette. Fixed during the audit: top bar overflowing at
960px, wordmark squeezed when the sidebar folded, AI line wrapping in the
folded sidebar, orange badges used as labels ("reads only", "Replied"), every
skill card outlined in green, empty space in the money summary, Stop AI icon
reading as a checkbox.
