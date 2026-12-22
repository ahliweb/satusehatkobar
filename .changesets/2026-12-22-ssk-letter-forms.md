---
bump: minor
type: content
impact: public
---

# Print the duty letter and the travel order in the layout of the regulation

A printed duty letter (ST) had no _Dasar_, _Kepada_ and _Untuk_. A travel order (SPD) could not print the transport, the place of departure, the number of days, the account or the number of its duty letter, although the employee had entered them and the officials had approved them. Both letters now follow Lampiran I of the regent's regulation 7/2025 (REQ-049, `docs/ssk/naskah-cetak.md`).

- Two new template blocks, `duty_form` and `travel_form`. In the template screen the button "Pakai susunan baku" fills an empty template with the standard structure; an administrator still checks and saves it, and another one publishes it.
- **A template that is already published keeps its list of blocks, but the blocks print their present form in every new letter.** It has no _Dasar_, _Kepada_ and _Untuk_ and no ten rows until a new version is published. What changes at once is the heading above the initials, the dots for a signer whose rank is not recorded, the place and date of a travel order, and parts I to VIII with a second signature on its back.
- The travel order shows the ten numbered rows, the initials and the signature on the front, and parts I to VIII on the back. More than four destinations are printed as a table.
- The letter office now sees the account that a journey is charged to, or the funding source of a cost line without an account (REQ-034). No amount is printed. Both are free text, so an amount typed into one of them would be. The letter office still cannot read the costs.
- A value without a source is printed as dots to be filled in by hand: the place of issue, _Kode No._, and the rank and cost class of an employee until their positions can be entered (#249). The letterhead has no logo yet (#251).
- Migration `9028` adds the two blocks to the check of the template table and refuses a form on the other letter. It writes no row.
- Letters already issued keep their words; a new print of them uses the new style sheet. A duty letter that was submitted before this release and is issued after it prints dots for the account, and the unit of an employee instead of the institution.
- **Do not go back to an earlier version once a template with one of the new blocks is published.** The earlier version skips a block it does not know: it would number and freeze letters without a body, and leave the body out of a new print. Letters already issued stay intact in the database.
