---
bump: patch
type: fix
impact: public
---

# A transfer or an ending takes effect on its day

The personnel data takes a transfer or the end of an employment before its day. Satu Sehat Kobar used it at once: as soon as a transfer for next month was entered, the employee lost the access to their present unit, and someone who retires next week could not be put on a duty order any more (issue #254).

- The unit of an employee is now the one they work in today (Asia/Jakarta). That holds for the access of an account, the staff picker, the executors of a duty order, the recorded positions and what a letter prints. Nobody has to do anything on the day itself.
- Someone hired for a later day is not offered as an executor before the first day.
- A position that begins on or after the day an employee leaves the unit is refused, and the message names that day. The new institution records its own from then on.
- Migration `9030` replaces two functions and one read policy with the same rule. It changes no table and no row.
- Not checked: whether an executor still works in the unit on the days of the journey. An order for a journey after a recorded transfer or ending is accepted.
