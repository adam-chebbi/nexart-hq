# Listing pages

Examples: Approvals, Files, Money (documents), Skills, Find clients.

```
PageHead: title · one-line lead                    [main action]
Tabs or filters (one row)
Alert (only if something blocks)
List: cards (Approvals, Skills) or a table (Files, Money)
EmptyState when the list is empty
```

- Cards when each item has content to read and decide on; a table when items
  are compared by columns.
- Filters and tabs sit in one row above the list (`.toolbar`).
- Each row shows its actions; right-click repeats them.
- Use `.page-wide` for tables, plain `.page` for cards.
