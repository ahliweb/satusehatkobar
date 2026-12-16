---
bump: patch
type: docs
impact: internal
---

# Close the gaps found in the SSK usability test plan

The prototype check of issue #152 found five gaps in the S1 usability plan, and the owner decided each on 2026-12-17. `docs/ssk/ux.md` and the K/02 moderator material now add an organization admin to the participants, a new task UXT-013 for the finance verifier (UXT-011 and UXT-012 already belong to the guest book), limit UXT-005 to dinas operators, and sharpen the success criterion of UXT-003. The prototype asks for the password again when an admin assigns an official (SOP-002 step 4; `ssk.office_holders.assign` is already `step_up` in the access spec) and carries one sample order, ST-5MWQD, waiting at the finance step with a cost line that does not fit. `tools/ssk/check-prototype.mjs` walks both. No product code changes.
