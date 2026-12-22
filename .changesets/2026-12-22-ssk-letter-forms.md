---
bump: minor
type: content
impact: public
---

# Print the duty letter and the travel order in the layout of the regulation

A printed duty letter (ST) had no _Dasar_, _Kepada_ and _Untuk_. A travel order (SPD) could not print the transport, the place of departure, the number of days, the account or the number of its duty letter, although the employee had entered them and the officials had approved them. Both letters now follow Lampiran I of the regent's regulation 7/2025 (REQ-049, `docs/ssk/naskah-cetak.md`).

- Two new template blocks, `duty_form` and `travel_form`. In the template screen the button "Pakai susunan baku" fills an empty template with the standard structure; an administrator still checks and saves it, and another one publishes it. **A template already published keeps its old blocks**: publish a new version to get the new layout.
- The travel order shows the ten numbered rows, the initials and the signature on the front, and parts I to VIII on the back. More than four destinations are printed as a table.
- The letter office now sees the account that a journey is charged to, printed without any amount (REQ-034). It still cannot read the costs.
- A value without a source is printed as dots to be filled in by hand: the place of issue, _Kode No._, and the rank and cost class of an employee until their positions can be entered (#249). The letterhead has no logo yet (#251).
- Migration `9028` adds the two blocks to the check of the template table and refuses a form on the other letter. It writes no row.
- Letters already issued keep their words; a new print of them uses the new style sheet.
- **Do not roll back after a letter was issued in the new layout.** The previous version leaves out the blocks it does not know, so a new print would miss the body of the letter. The frozen content stays intact.
