---
bump: patch
type: fix
impact: public
---

# A duty order says who has it, why it came back and who may change it

The screen of a duty order in Satu Sehat Kobar named an office and no person, and gave the reason of a return only in the last row of a table far below the form (issue #287).

- The top of the screen and of the review now names the office and the official who has the order and since when, or the letter operator once it is approved. An order that was returned, rejected, cancelled or revoked says there who did it, when and why (REQ-013).
- The timeline named the official who was planned when the order was submitted, also after somebody else took over the office. It now names who may decide the step today. It also shows that an ST was revoked, with the reason, and shows the issuing once instead of once per letter.
- An executor who is not the author of an order was offered forms and buttons that the server refuses. They now read the order without them, and the screen says that only its author can change it. `GET /api/v1/ssk/duty-orders/{dutyOrderId}` answers with `createdByMe`.
- The list of duty orders names the author of a draft or a returned order and the letter operator of an approved one, instead of "no one".
- Nothing new is stored, and no permission changes.
