---
bump: patch
type: fix
impact: public
---

# A reason that somebody had to type can be read again

Returning and cancelling an agenda, and ending the term of an office holder early, ask for a reason of at least 10 characters (issue #279). The reason was stored and then shown to nobody: the employee whose agenda came back had to ask the officer what to change.

- The detail of an agenda shows the reason of the last return until the agenda is confirmed, and the reason of a cancellation, with the time and whether its author or an officer of the unit gave it (REQ-002, REQ-004).
- The list of agendas marks a draft that was returned.
- The table of office holders shows on which day and why a term was ended early, to everyone who may read that table. The dialog now says so before the reason is typed (REQ-031).
- The API answers carry both reasons: `lastReason` of an agenda and `revokeReason` of an office holder. Nothing new is stored, and no permission changes.
- A word that is wider than the screen, such as a link in the task of a duty order, is broken. It pushed the page of a phone sideways (NFR-05).
- The contract that the application serves describes both fields, and a test now holds it to the product contract. No check compared the two before.
