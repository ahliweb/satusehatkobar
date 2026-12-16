---
bump: patch
type: dependency
impact: internal
---

# Close GHSA-rfgr-cjwv-66j6 by moving semver to 7.8.6 in the lockfile

`bun audit` started reporting a moderate advisory against `semver` 7.8.5 (ReDoS in range parsing, affected `>=7.0.0 <7.8.6`), which turned `local-ci/security` red on `main`. Every dependent declares a `^7` range, so `bun audit fix` moved the single resolved version to 7.8.6 in `bun.lock` with no `overrides` entry and no `package.json` change. `bun audit` reports no vulnerabilities afterwards and `bun run check:lockfile` is in sync.
