---
bump: patch
type: fix
impact: public
---

# An agenda offers its reader only what the server will accept

In Satu Sehat Kobar the detail of an agenda chose its buttons by the role of the reader alone. An official who holds no office in the unit of the agenda was offered to confirm, return or cancel it, and an acting head who works in another unit was offered to create a duty order from it. The server refused each of them, a duty order only after its form had been sent (issue #294).

- Confirming and returning are offered to the officers of the unit, cancelling to them and to the author, and creating a duty order to those who may create one for that unit. Another official or employee reads who takes the next step, also behind a link to the form of the duty order (REQ-002, REQ-004, REQ-005).
- When an action is refused because things have changed since the page was opened, the screen reads the agenda again.
- Every agenda of the API carries two read-only fields, `mayDecide` and `mayCreateDutyOrder`. Who may decide or create does not change. There is no migration and no new permission.
