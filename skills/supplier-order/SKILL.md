---
name: supplier-order
description: Prepare a supplier order from stock levels and usual consumption.
metadata:
  title: Supplier order list
  department: operations
  version: "1.0.0"
  author: Nexart HQ
  level: text
---

# Supplier order list

## Method
For each item: current stock, usual weekly use, delivery delay, safety stock. Order = (weekly use x weeks until next delivery) + safety stock - current stock.

## Output
Table per supplier: item, quantity, unit price if known, total. Then the message to the supplier as a draft.

## Rules
Placing the order needs owner approval. Unknown prices stay [ ].
