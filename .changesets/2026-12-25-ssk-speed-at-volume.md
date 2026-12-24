---
bump: patch
type: fix
impact: public
---

# The approval queue and the staff search stay fast on a year of data

In Satu Sehat Kobar two kinds of reads became slow as the number of duty orders grew (issue #307). Measured on a busy work machine with 4,300 duty orders and 308 employees, the 95th percentile was 2.4 to 3.3 seconds for the approval queue of the head of a busy unit, and 2.2 to 3.4 seconds for the search for an employee in the duty order form and in the list of positions. It is now below 0.3 seconds for both.

- PostgreSQL no longer compiles a statement just in time while an SSK request runs. Behind the row policies the approval queue and the details of a duty order crossed the cost limit for it. The setting is local to the transaction; the setting of the server stays as it is.
- The two staff searches settle who is on the page before they look up the units and positions. Before, PostgreSQL read all employees once for each pair of an employee and an office as soon as there were a few hundred duty orders.
- `bun run ssk:load` takes `--history`, which adds finished duty orders of the past year, and `--each`, which times every read on its own. `docs/ssk/hasil-uji-beban.md` has the results and their limits.
- Who sees what stays the same. No migration, permission, route or setting changes.
