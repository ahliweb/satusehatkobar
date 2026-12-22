---
bump: minor
type: content
impact: public
---

# Export costs and full employee numbers under a database role of their own

The owner decided that an exit export carries the costs and the full employee numbers (OD-27, ADR-SSK-0016). Without them a copy cannot show what a trip cost or whom a letter named. The worker role must not gain that reading: it runs every few minutes, an export runs rarely. The export therefore has its own role, and the worker now reads less than before.

- Migration `9027` creates `awcms_ssk_export`, shipped `NOLOGIN`. It reads the exported columns and adds its own audit rows, and nothing else. `awcms_worker` keeps only the columns that the scan job and the metrics job read, so it no longer reads the content of a letter.
- `bun run ssk:export` now needs `--operator-id=<user id>`: an active user of that tenant, recorded in the audit log. It connects through `SSK_EXPORT_DATABASE_URL` only and refuses to start next to a shared login. `bun run config:validate` fails when that variable is part of a deployment's environment.
- The folder has format version 2, with the cost lines and the full numbers in it. `bun run ssk:export:verify` still checks version 1 folders.
- A letter or a round that no longer matches its recorded fingerprint makes the export `partial`. It is still written, so one damaged row does not block an exit.
- A run that is stopped (Ctrl-C, `SIGTERM`) removes its unfinished folder and records the failure. The limit of a run is four hours, not the 15 minutes of an ordinary job.
- `bun run security:readiness` checks the exact rights of the role and warns while it can log in or still has an open session.
- Nothing was run against a server. Opening and closing the role is an operator step (`docs/ssk/penerapan.md`, section 14).
