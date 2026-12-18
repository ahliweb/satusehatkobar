---
bump: patch
type: structure
impact: internal
---

# Add the `local-ci/e2e-ssk` leg

SSK admin e2e specs and the SSK mock Playwright suite ran only on a developer's machine, because no leg ran `*.e2e.ts` under `apps/cms` (issue #207). The new leg runs the mock suite, then starts its own PostgreSQL 18.7 container, migrates, builds and serves `apps/cms`, initialises a tenant and runs every `tests/e2e/admin-ssk-*.e2e.ts` spec. It removes only the container and process it started. Run it with `bun run ci:e2e-ssk`. Whether it becomes a required check is the owner's decision.
