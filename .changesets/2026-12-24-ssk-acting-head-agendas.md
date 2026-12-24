---
bump: patch
type: fix
impact: public
---

# The head of a unit reads and decides its agendas, wherever they work

In Satu Sehat Kobar the agendas an official could open followed the unit they work in. An acting head (Plt or Plh) who works in another unit saw none of the agendas of the unit they head, and confirming one was answered with "not found" (issue #292).

- The register of officials now opens the agendas of a unit to its head, definitive or acting, for as long as the term runs (REQ-002, REQ-003, REQ-004; owner decision of 24 December 2026, OD-31). The head reads, confirms, returns and cancels them, and a proposal shows on their home screen.
- The head is the holder of the office `unit_head`, or of `final_approver` at the top of an institution. The units below, the other offices of the unit, and writing agendas or duty orders for it stay closed.
- The account still needs the role `ssk_pejabat` and an enrolled second factor. There is no migration and no new permission.
