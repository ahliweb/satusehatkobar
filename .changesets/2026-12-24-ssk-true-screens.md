---
bump: patch
type: fix
impact: public
---

# The screens of an agenda, a duty order and its letters state only what is true at that moment

Found by opening every Satu Sehat Kobar screen on a real server as each role (issue #301).

- The letters screen names the templates and the signers of the travel orders only together with the issue form. An employee who opened the letters of their own order always read that both lists could not be read, because that role may not read them, and the letter office read the same for a moment while they were loading.
- The print preview and its list of other letters name the executor of each travel order (SPD).
- The preview of the approval steps no longer says, before the order is submitted, that the first step waits for a decision.
- Quantities, unit prices and file sizes read as people write them: "2 hari", not "2.00 hari". What is sent and stored stays the same.
- On an agenda the next step of this reader is the only main button. The detail pages name their list in the breadcrumb.
- No migration, permission or route changes.
