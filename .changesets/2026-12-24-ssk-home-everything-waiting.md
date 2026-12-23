---
bump: minor
type: content
impact: public
---

# The home screen names everything that waits for its reader

The home screen of Satu Sehat Kobar showed approval steps only (issue #283). An employee whose duty order was sent back, an officer with a proposed agenda and a letter operator with approved duty orders all read "nothing waits for you".

- The screen now also lists the duty orders and agendas of the reader that were sent back, the proposed agendas of a unit where the reader holds an office, and the approved duty orders that the reader may issue. The longest waiting is on top. Each row says since when it waits and has one link to where it is done (REQ-082).
- A list that could not be read is named, with a button to try again, and then the screen does not say that nothing waits.
- `GET /api/v1/ssk/agendas` and `GET /api/v1/ssk/duty-orders` take `awaitingMe=true`. An agenda says since when it has its status (`statusSince`), and a duty order of a list says when its approval round was last decided on (`lastDecisionAt`).
- Nothing new is stored, and no permission changes.
