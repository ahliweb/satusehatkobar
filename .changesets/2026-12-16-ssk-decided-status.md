---
bump: patch
type: docs
impact: internal
---

# Add a `diputuskan` status to the SSK organization spec

`docs/ssk/spec/organization.yaml` knew only `terverifikasi` (rule text read) and `usulan` (waiting for a decision). Owner decisions OD-02, OD-04, OD-15 and OD-16 are recorded but do not mean the rule text was read, so a third value, `diputuskan`, now exists. The spec gate in `tools/ssk/lib.ts` accepts the three values for unit kinds, signatories and the new per-level `status` of `default_policies`, and rejects anything else. The generated organization catalog shows the status of each approval flow, so a decided flow is no longer headed as a proposal. The pharmacy and laboratory UPTD flows stay `usulan` until #154.
