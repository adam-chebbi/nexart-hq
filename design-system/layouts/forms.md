# Form pages

Examples: Money → Company details, Inbox → Connect your inbox, Settings tabs.

```
PageHead
Card
  short explanation (what this is for, where it is stored)
  FormGrid (two columns, one in narrow content)
  form-actions: [main action] [secondary]
```

- Say where the data goes before asking for it ("kept in the system vault").
- Group long settings into `Tabs`, not one long scroll.
- Save explicitly; confirm with a toast or inline note; keep the person on the
  page unless the next step is obvious (saving company details returns to
  Invoices).
