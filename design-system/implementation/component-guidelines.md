# Component guidelines

## Before adding anything

1. Look in [`kit.tsx`](../../src/design/kit.tsx) and
   [`components.css`](../../src/design/components.css). Most needs are a tone
   or a size of something that exists.
2. If it is used by one screen only, it is screen CSS, not a component.
3. If two screens need it, add it here, with every state (default, hover,
   focus-visible, active, disabled, loading, error) and both themes.

## Writing a component

- Classes: lowercase, `block` and `block-part` (`.alert`, `.alert-body`),
  modifiers as extra classes (`.btn-small`) or ARIA attributes
  (`aria-pressed`, `aria-selected`, `aria-sort`, `aria-invalid`). Prefer ARIA
  when the state is meaningful to assistive tech.
- Values from tokens only. Logical properties only (`inline-start`, not `left`).
- React components are small functions with typed props, no context or
  providers. Global hosts (`ConfirmHost`, `ToastHost`) are rendered once in
  `Shell`; callers use plain functions (`confirmAction`, `toast`).
- Text goes through `t()`; new strings need French in `src/i18n/fr.ts`
  (the i18n test fails otherwise). Strings in data tables must be added to the
  test's collected keys.
- Keyboard: anything clickable is a `<button>` or `<a>`; lists of options get
  arrow keys; overlays trap focus and close on Esc.

## Using components in a screen

```tsx
<div className="page page-wide">
  <PageHead title={t("Money")} lead={t("…")} actions={<Tabs … />} />
  {!billing && <Alert tone="accent" action={<button className="btn btn-small">…</button>}>…</Alert>}
  <section className="card">
    <div className="stats"><Stat … /><Stat … needs={late > 0} /></div>
    <BarChart title={t("Paid by month")} data={…} format={fmt} />
  </section>
  <button className="btn btn-primary">{t("New invoice")}</button>
  …
</div>
```

## Do not

- Add a `style={{…}}` for anything but a computed value (a bar width, a menu
  position).
- Use `--color-accent` for anything that does not need the owner.
- Create a second dialog, toast, tab or pill implementation.
- Hide an action behind hover or right-click only.
