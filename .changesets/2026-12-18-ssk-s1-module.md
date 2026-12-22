---
bump: minor
type: content
impact: public
---

# Add the `ssk` module: from agenda to issued letter

Satu Sehat Kobar gains its own additive module in `apps/cms/src/modules/ssk/`, built slice by slice under the owner's exception to Gate 9 (ADR-SSK-0014). Every table forces row-level security with a tenant policy and a restrictive scope policy. The API checks the permission of a request, and the database limits what the request reaches to the scope of that permission.

- Migrations `9000` onward add the `awcms_ssk_*` tables, the `ssk.*` permissions each route enforces, and guard triggers for separation of duties.
- Admin screens for units and office holders, approval policies and document templates (versioned), agendas, duty orders with members, destinations and server-computed costs, the approval queue, and issued letters with their signed scans.
- A submitted duty order is frozen as a round, and officials decide it step by step. An approved one is issued as letters, numbered from one sequence per unit, document type and year. Every number begins with `CONTOH/` until the official pattern is decided (OD-03).
- New `/api/v1/ssk/*` operations, documented in `apps/cms/openapi/modules/ssk.openapi.yaml`.
- An existing tenant must run `bun run identity-access:permissions:backfill` in `apps/cms` after migrating, so its roles receive the new permissions.
- No production deployment happened.
- A local load test (`bun run ssk:load`, loopback only) and a phone e2e spec measure NFR-01 and REQ-037. The admin topbar no longer makes the page 20 px wider than a 360 px screen (the account cluster may now shrink); this edits `apps/cms/src/styles/admin.css`, an upstream file.
- The exit export (`bun run ssk:export -- --tenant-id=<id> --out=<new folder>`, offline check `bun run ssk:export:verify`) writes one CSV per table, one JSON file per frozen snapshot, the clean signed originals byte for byte, a manifest and a checksum list. What it carries and which database role runs it: see "Export costs and full employee numbers under a database role of their own". Restoring into a real empty environment is an operator step.
- Operating signals: `bun run ssk:metrics:check` (a read-only job, every five minutes in the example crontab) reads the oldest open approval step and how many passed their limit, the oldest pending signed scan, the oldest pending domain event delivery, refused reads per user, `MEMBER_CONFLICT` refusals and the number ledger against the letters, as counts and ages only, and ends `partial` with one warning log line per signal past its limit. `ops/ssk-backup-age-check.sh` reports the age of the last good backup. No alert channel or recipient is configured; that is an operator step.
- Operations runbook and first units: `docs/ssk/runbook-operasi.md` (release, migration, permissions, backup and restore, file store, rollback, alert response, incidents, user support, manual emergency numbering, revocation) and `bun run ssk:bootstrap` (an owner-connection operator command that creates a tenant's first dinas, UPTD and puskesmas units and gives the first institution administrator the role `ssk_admin_lembaga`; idempotent, one transaction, dry run by default, audited with codes and counts only). No migration. The official number pattern, the alert channel, the memory limits of the containers and the backup hour remain open, and nothing was run against a server.
