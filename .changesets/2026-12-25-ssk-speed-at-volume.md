---
bump: patch
type: fix
impact: public
---

# The approval queue and the staff search stay fast on a year of data

In Satu Sehat Kobar two kinds of reads became slow as the data grew (issue #307). With 4,300 duty orders the approval queue of the head of a busy unit took more than two seconds, and so did the search for an employee in the duty order form and in the list of positions. At fifteen requests a second the server refused 21 of 450.

- PostgreSQL no longer compiles a statement just in time while an SSK request runs. Behind the row policies almost every read crossed the limit for it. The setting is local to the transaction; the setting of the server stays as it is.
- The two staff searches settle who is on the page before they look up the units and positions. Before, PostgreSQL paired every employee with every office.
- `bun run ssk:load` takes `--history`, which adds finished duty orders of the past year, and `--each`, which times every read on its own. `docs/ssk/hasil-uji-beban.md` has the results and their limits.
- Who sees what stays the same. No migration, permission, route or setting changes.
