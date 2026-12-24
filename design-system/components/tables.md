# Tables

Class `table` (also `files`, `usage-table`, `money-table` for their extras) on
a plain `<table>`, wrapped in `.table-wrap` when it can be wider than its page.

| Feature | How |
|---|---|
| Header | Small caps, muted, sticky inside a scrolling wrap |
| Rows | Divider lines, hover tint, `aria-selected="true"` for the current row |
| Numbers | `td.n` / `th.n`: tabular figures, end-aligned |
| Actions | Last cell `td.table-actions`: visible buttons, end-aligned, never hover-only |
| Dense | `.table-compact` |
| Sortable | `th.sortable` with `aria-sort`; the arrow is drawn from the attribute |
| Right-click | `useContextMenu` on the row, repeating its buttons |

Rules: a header for every column (`scope="col"`; an actions column gets an
`sr-only` name); paths and ids in `code.path` so they can be selected; empty
tables are replaced by an `EmptyState` with a first step.
