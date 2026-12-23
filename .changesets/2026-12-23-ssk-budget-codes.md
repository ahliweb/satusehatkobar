---
bump: minor
type: content
impact: public
---

# Choose the funding source and the account code of a cost line from one shared list

Funding sources and account codes were typed by hand on every cost line, so one source could be written in several ways and its costs could not be added up. The owner decided on 23 December 2026 that every institution uses one list and that the administrator of the health office (dinas) fills it (OD-05, issue #260, REQ-079).

- The new page "Sumber dana dan rekening" (`/admin/ssk-budget-codes`) shows the list to employees, officials, finance staff, auditors and administrators. The administrator of the dinas adds an entry, changes its explanation, and switches it off or on again. The kind and the code of an entry never change and no entry is deleted, because cost lines and letters carry a copy of the code; a code that was added wrongly, also in its letter case, is switched off and added again.
- The cost step of the duty order wizard offers the active entries only. A code that was stored earlier and is no longer on the list stays readable, is marked, and has to be replaced before the order is submitted.
- A submitted duty order and an issued letter keep the code they were written with, whatever happens to the list afterwards.
- The exit export carries the list and writes format version 3. `ssk:export:verify` still checks folders of versions 1 and 2.
- Before a deployment is used again: migrations 9031 and 9032, two new permissions, and a list that is empty until the dinas fills it. Without an entry nobody can add a cost line. The steps are in `docs/ssk/runbook-operasi.md`, sections 2 and 3.
