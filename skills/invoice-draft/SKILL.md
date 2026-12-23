---
name: invoice-draft
description: Prepare an invoice draft with the legal mentions to check, ready for the owner to send.
metadata:
  title: Invoice draft
  department: finance
  version: "1.0.0"
  author: Nexart HQ
  level: text
---

# Invoice draft

## When to use
Work is delivered or a deposit is due.

## Method
1. Collect: client name and address, items, quantities, unit prices, tax rate, due date, payment method.
2. Number it [INV-YYYY-NNN] unless the owner gave a numbering rule.
3. Compute totals exactly: subtotal, tax, total. Show the arithmetic.

## Output
Markdown invoice: header, client, table of items, totals, due date, payment details [IBAN?], notes.

## Rules
Never send it. Never invent a tax number or IBAN. End with "Draft: check the legal mentions required in your country."
