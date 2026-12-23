---
bump: minor
type: content
impact: public
---

# Name the executors whose rank is not recorded before a duty order is submitted

A letter prints dots for the rank and the travel class of an employee whose position nobody has recorded, and those dots stay: the details are copied when the duty order is submitted. The creator could not see this coming. The owner decided on 23 December 2026 that such a duty order is not refused and that its creator is warned (OD-28, issue #261).

- The last step of the wizard names these employees above the submit button, says that the letter will print dots, and says who can record the missing details. The button stays enabled.
- An employee who is not a civil servant and has a recorded position without a rank is not named. Neither is one who has left: the submission refuses that duty order.
- The API answers the names in `membersWithoutPosition` of the approval preview. There is no migration and no new permission.
