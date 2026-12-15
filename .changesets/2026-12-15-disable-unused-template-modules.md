---
bump: patch
type: docs
impact: internal
---

# Document and verify disabling the template modules SSK does not use

Issue #151. The template carries 41 modules; most are not part of SSK (ADR-SSK-0001). This change lists them and records how to switch the unused ones off per tenant, using the platform's own module lifecycle API. No `apps/cms` code changed and nothing was deleted.

- `docs/ssk/modul-tenant.md` classifies every registered module (9 used, 2 dependencies, 7 kept pending an owner decision, 23 disabled), with the disable order, the rollback, and the local results.
- A disabled module answers 403 `MODULE_DISABLED`, not the 404 the issue assumed; that is recorded as an owner decision rather than changed.
- `tests/ssk-modul-tenant.test.mjs` fails when the table drifts from the module registry or the disable order violates a dependency.
