---
bump: minor
type: content
impact: public
---

# Record the rank, the position and the travel class of an employee

A duty letter and a travel order print the rank, the position and the travel class of each employee (REQ-049), but nothing could record them, so every letter carried dots to be filled in by hand. The administrator of an institution now records them in the screen "Unit dan pejabat" (REQ-078, issue #249).

- The list shows the active employees of the administrator's units, each with what is recorded now and what is already recorded for a later day. A filter shows those who have nothing yet.
- An entry begins on a day. A new one ends the earlier one on that day. An entry with the same first day replaces a mistake: the replaced one is voided and kept. Letters already issued do not change.
- After a transfer the position of the former unit is no longer printed. The employee counts as not filled in until the new institution records one, from the day of the transfer at the earliest. The same holds for a row that was loaded into the database earlier for a unit the employee does not work in now.
- The rank of an official who signs the duty letters of another institution, such as an acting head sent by the dinas, is now printed on them. That institution reads the position the signer has today and no other position of the dinas.
- Migration `9029` adds the void columns, the guards and the write policies of `awcms_ssk_staff_positions`. It writes no row. There is no new permission: recording a position belongs to managing units (`ssk.units.manage`), which needs a second factor since REQ-077.
- A duty order whose executor has no recorded position can still be submitted, and its letters print dots. Whether it should be refused is an open decision (OD-28).
- Do not install an earlier version again once a position has been recorded through the screen: it does not know voided entries, reads such an employee twice and can print a voided rank on a new letter (runbook section 16).
- Positions are recorded one at a time. There is no import, and the personnel data of the platform is not changed.
- In every form of Satu Sehat Kobar the links of the error summary now stand far enough apart to be hit one by one (WCAG 2.2, 2.5.8).
- A transfer that is entered in the personnel data before its day takes effect in the whole module at once. That was so before this change and is tracked as issue #254.
