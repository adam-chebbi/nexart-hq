# Dashboard: Today

Nexart HQ has no metrics dashboard. The home screen is **Today**
([`Today.tsx`](../../src/screens/Today.tsx)), a ranked to-do list:

1. Date and greeting (title).
2. **Do now**: what needs the owner, ranked by `doNow.ts` (drafts waiting, late
   invoices, quotes and leads to follow up, missed posts), each with one button. The first item has the
   sunrise icon.
3. **First steps** (until done or hidden): progress and six links.
4. **Done in the last day**: what agents finished, with links to the files.

Rules: no stat tiles for their own sake, no charts on Today, nothing that is not
actionable or a record of real work. When nothing needs the owner, Do now says
so plainly.
