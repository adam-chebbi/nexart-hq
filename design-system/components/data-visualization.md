# Data visualization

Charts exist only where there is real data and a question it answers. Today:
**Money → "Paid by month"**, the last six months of paid invoices in the main
currency, from `paidByMonth()` in
[`src/domain/finance.ts`](../../src/domain/finance.ts) (tested). It appears
after the first paid invoice; before that the three `Stat` figures are enough.

Component: `<BarChart title data format series>` in
[`src/design/chart.tsx`](../../src/design/chart.tsx).

## Rules it follows

- **Form**: change over time of one measure → bars, one series, one axis.
  A single headline is a `Stat`, not a chart.
- **Marks**: bars at most 40px wide with 4px rounded tops, square on the
  baseline; three recessive gridlines with round values; month labels below.
- **Labels**: only this month and the best month carry a value; never a number
  on every bar. Values use text tokens, not the series color.
- **Hover**: the whole column is the hit target; a tooltip shows the full month
  and the value; other bars dim.
- **Table view**: "Show table" swaps the chart for an accessible table. The
  SVG also has `role="img"` with every value in its label.
- **Forced colors**: bars become `CanvasText`.

## Colors

Series colors are `--chart-1` … `--chart-4` in fixed order (never cycled), plus
`--chart-context` for "other" and `--chart-grid`. Sunrise is never a series.

| Slot | Dark | Light |
|---|---|---|
| 1 | `#338ced` | `#257de0` |
| 2 | `#00a888` | `#00b894` |
| 3 | `#d28e05` | `#f2a600` |
| 4 | `#9887ef` | `#6a4ce2` |

Checked with the dataviz palette validator (lightness band, chroma, CVD
separation, normal-vision separation, contrast) on `--color-surface` in both
themes. Dark passes everything. In light, slots 2 and 3 are under 3:1 on white,
so any chart that uses them must keep value labels and the table view. With
more than four series, group the rest into "Other" or use small multiples.
