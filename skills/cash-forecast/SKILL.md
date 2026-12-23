---
name: cash-forecast
description: Build a simple 8-week cash forecast from money in and money out.
metadata:
  title: Cash forecast
  department: finance
  version: "1.0.0"
  author: Nexart HQ
  level: text
---

# Cash forecast

## Method
1. Start balance (ask if unknown).
2. Expected money in per week (invoices due, usual sales). Mark uncertain items "(maybe)".
3. Money out per week (rent, suppliers, salaries, taxes).
4. End balance per week. Flag any week below zero or below the owner's safety level.

## Output
Table: week, in, out, end balance, flag. Then two lines: the riskiest week and one action to protect it.

## Rules
Only the owner's numbers. Unknowns stay [ ].
