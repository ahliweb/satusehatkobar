---
bump: minor
type: content
impact: public
---

# Judge uploaded scans with a ClamAV daemon on our own server

Until now every uploaded signed scan stayed held, because no scanner existed (OD-26). The job `ssk:files:scan` can now ask a ClamAV daemon, and a clean answer signs the document (ADR-SSK-0008). No server runs the daemon yet: installing it is an operator step (`docs/ssk/penerapan.md`, section 13).

- Only the daemon's own clean answer opens a file, and only with signatures younger than the owner's limit. No connection, a time limit, a limit of the daemon or an unknown answer keeps the file held and never served.
- New variables: `SSK_CLAMD_HOST`, `SSK_CLAMD_PORT` and `SSK_CLAMD_MAX_SIGNATURE_AGE_DAYS`. The age limit has no default in code or in compose; the owner decided 7 days on 2026-12-22 (OD-26), and the two example env files carry that value. `bun run config:validate` fails on half a configuration.
- `ops/ssk/clamav.override.yaml` adds two services from one image, pinned by digest and without root: the daemon, on a network without a way out that only the scan job shares with it, and freshclam, which fetches the signatures. Together they are limited to 4 GiB.
- One run now asks about every waiting file, the newest first, instead of the 50 oldest. A file that can never be judged no longer keeps its place in front of the others.
- A file whose object is not in the store is now held instead of rejected. A rejection is final, and the store may only be the wrong one or not filled yet.
- The status line of the job names the reason a file is held, the log names the file, and the runbook explains each reason.
