---
bump: patch
type: fix
impact: public
---

# The screens of an official stay fast and complete after years of duty orders

In Satu Sehat Kobar every request of an official carried the ids of all the duty orders they had ever handled, and the database went through those ids again for each access rule of a statement (issue #308). With five years of data the approval queue of a head took 1.3 to 1.4 seconds (p95), the timeline of an order 1.2 to 1.6, and eight or nine of the 48 measured reads passed the 500 ms of NFR-01; now none does.

- A request about one duty order, one approval step or the approval queue now says so, and carries that order, or the orders that wait for a decision, alone.
- The duty orders of an official are found by the offices they hold and by what they decided in offices they have left, each through its index.
- The list of duty orders settles which ones are on the page before it reads what it shows of them.
- Of an official with more than 20,000 duty orders the oldest are left out of the lists, and that official cannot open or revoke their letters. An order that waits for their decision is never left out. Before, any of them could be missing.
- `bun run ssk:load --each` times 48 reads instead of 38. `docs/ssk/hasil-uji-beban.md` has the results and their limits.
- Who sees what stays the same. No migration, permission, route or setting changes.
