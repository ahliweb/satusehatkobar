---
bump: minor
type: content
impact: public
---

# Add the `ssk` module: master data, approval policies, agendas and duty order drafts

Satu Sehat Kobar gains its own additive module in `apps/cms/src/modules/ssk/`, built slice by slice under the owner's exception to Gate 9 (ADR-SSK-0014). Every table forces row-level security with a tenant policy and a restrictive scope policy, and authorization is checked by the API and again by the database.

- Migrations `9000` onward add the `awcms_ssk_*` tables, the `ssk.*` permissions each route enforces, and guard triggers for separation of duties.
- Admin screens for units and office holders, approval policies and document templates (versioned), agendas, and duty order drafts with members, destinations and server-computed costs.
- New `/api/v1/ssk/*` operations, documented in `apps/cms/openapi/modules/ssk.openapi.yaml`.
- An existing tenant must run `bun run identity-access:permissions:backfill` in `apps/cms` after migrating, so its roles receive the new permissions.
- Submission, official decisions, documents and numbering are not here yet. No production deployment happened.
- A local load test (`bun run ssk:load`, loopback only) and a phone e2e spec measure NFR-01 and REQ-037. The admin topbar no longer makes the page 20 px wider than a 360 px screen (the account cluster may now shrink); this edits `apps/cms/src/styles/admin.css`, an upstream file.
