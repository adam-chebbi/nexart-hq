# Design philosophy

Nexart HQ is a desktop app where one owner runs a small company with AI agents
as staff. The owner opens it a few times a day to see what needs them, decide,
and leave. The design serves that loop.

## Principles

1. **Calm by default, loud only for the owner.** The interface is night blue
   and dawn white. Sunrise orange appears only where something waits for the
   owner: a count, the "Do now" icon, a late invoice, an approval dot. If
   everything is orange, nothing is. (PRD §9.4)
2. **The human decides.** Agents prepare; the owner approves. Every draft shows
   what it is, who it affects, why, what it cost and whether it can be undone.
   Anything hard to undo goes through `confirmAction()` with the exact facts.
3. **Show real things.** No fake activity, no placeholder charts, no invented
   numbers. A chart appears only when there is data behind it (Money shows
   "Paid by month" only after a first paid invoice). Unknowns stay in
   `[brackets]`.
4. **One way to do each thing.** One main button per screen, one dialog
   component, one status pill, one way to show an error. A new pattern needs a
   reason that the existing ones cannot cover.
5. **Desktop, not a web page.** Fixed chrome (top bar, sidebar, status bar),
   content that scrolls inside it, keyboard first (Ctrl+K, Alt+1–4, Ctrl+B, ?),
   right-click menus that mirror visible buttons, print, tray, notifications.
6. **Quiet craft.** No gradients except the onboarding dawn, no glass, no glow,
   no robots or brains. Shadows only on things that float (menus, dialogs,
   toasts). Motion under 250 ms and only to explain a change (a dialog
   arriving, a drawer sliding in). Reduced motion turns it off.
7. **Readable for everyone.** AA contrast, visible focus, labels on every
   control, French and English today, logical CSS properties so Arabic (RTL)
   can follow.

## What this rules out

- Dashboards of decorative stats. The home screen is a ranked "Do now" list.
- Badges on everything. `Count` is for numbers that need the owner; `Pill` for
  states; neither is decoration.
- Hidden features. Nothing lives only in a right-click menu or on hover.
- Colored text for series or categories. Text wears text tokens; color marks
  carry identity.
