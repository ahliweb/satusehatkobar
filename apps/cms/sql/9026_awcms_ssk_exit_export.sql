-- `ssk` exit export: the seat of the export in the database (issue S1/24, EXIT-001).
-- Builds on `sql/9025`, which gave the background role `awcms_worker` its first seat
-- (the scanner) and limited the restrictive scope policies of the documents to `awcms_app`.
--
-- The exit export (`bun run ssk:export`, `docs/ssk/blueprint.md` section 8) reads the
-- records of one tenant to hand them over: units, office holders, agendas, duty orders,
-- decisions, the number book, letter snapshots and the list of signed scans. It runs as
-- `awcms_worker`, a background job with no acting user, so what this file does is make
-- the DATABASE decide how much of the tenant that seat can read:
--
--   1. The restrictive scope policies (REQ-029, access-control section 4) need an acting
--      user, which a job does not have. They are limited to the request role `awcms_app`,
--      exactly as `sql/9025` did for the documents; the worker reads under tenant
--      isolation only (`awcms_ssk_*_tenant_isolation`, which stays PUBLIC).
--   2. The worker is granted `SELECT` on the COLUMNS the export writes and on nothing
--      else, so a column added to one of these tables later is not readable by it until a
--      migration lists it (`tests/integration/ssk-export.integration.test.ts` holds this
--      list equal to `domain/exit-tables.ts`). It gets no INSERT, UPDATE or DELETE.
--   3. Three tables stay closed to the worker, on purpose, by two walls each: no grant
--      and a scope policy that still applies to every role.
--        awcms_ssk_duty_order_cost_lines   REQ-034, costs
--        awcms_ssk_duty_order_round_parts  REQ-034 and REQ-035, costs and full numbers
--        awcms_ssk_staff_positions         personal reference data, not in EXIT-001
--      The export therefore cannot carry a cost or a full employee number even by a bug
--      or a flag; the owner decides whether it ever should (OD-27).

-- 1. The scope policies apply to requests only ------------------------------------------
ALTER POLICY awcms_ssk_units_scope_read ON awcms_ssk_units TO awcms_app;
ALTER POLICY awcms_ssk_unit_service_areas_scope_read ON awcms_ssk_unit_service_areas TO awcms_app;
ALTER POLICY awcms_ssk_office_holders_scope_read ON awcms_ssk_office_holders TO awcms_app;
ALTER POLICY awcms_ssk_agendas_scope ON awcms_ssk_agendas TO awcms_app;
ALTER POLICY awcms_ssk_agenda_events_scope ON awcms_ssk_agenda_events TO awcms_app;
ALTER POLICY awcms_ssk_duty_orders_scope ON awcms_ssk_duty_orders TO awcms_app;
ALTER POLICY awcms_ssk_duty_order_members_scope ON awcms_ssk_duty_order_members TO awcms_app;
ALTER POLICY awcms_ssk_duty_order_destinations_scope ON awcms_ssk_duty_order_destinations TO awcms_app;
ALTER POLICY awcms_ssk_approval_policies_scope_read ON awcms_ssk_approval_policies TO awcms_app;
ALTER POLICY awcms_ssk_approval_policy_steps_scope_read ON awcms_ssk_approval_policy_steps TO awcms_app;
ALTER POLICY awcms_ssk_duty_order_rounds_scope ON awcms_ssk_duty_order_rounds TO awcms_app;
ALTER POLICY awcms_ssk_approval_steps_scope ON awcms_ssk_approval_steps TO awcms_app;
ALTER POLICY awcms_ssk_approval_decisions_scope ON awcms_ssk_approval_decisions TO awcms_app;
ALTER POLICY awcms_ssk_document_templates_scope_read ON awcms_ssk_document_templates TO awcms_app;
ALTER POLICY awcms_ssk_number_sequences_scope ON awcms_ssk_number_sequences TO awcms_app;
ALTER POLICY awcms_ssk_document_numbers_scope_read ON awcms_ssk_document_numbers TO awcms_app;

-- 2. The worker reads exactly the exported columns -----------------------------------------
GRANT SELECT (id, tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, letterhead_address, letterhead_contact, logo_media_id, status, created_at, created_by, row_version, service_area_version)
  ON awcms_ssk_units TO awcms_worker;
GRANT SELECT (id, tenant_id, unit_id, unit_kind, village_code, region_dataset_id, created_at, created_by)
  ON awcms_ssk_unit_service_areas TO awcms_worker;
GRANT SELECT (id, tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref, effective_from, effective_to, revoked_at, revoke_reason, created_at, created_by)
  ON awcms_ssk_office_holders TO awcms_worker;
GRANT SELECT (id, tenant_id, unit_id, title, description, starts_at, ends_at, location_text, region_code, region_dataset_id, status, row_version, created_at, created_by)
  ON awcms_ssk_agendas TO awcms_worker;
GRANT SELECT (id, tenant_id, agenda_id, from_status, to_status, reason, created_at, created_by)
  ON awcms_ssk_agenda_events TO awcms_worker;
GRANT SELECT (id, tenant_id, tracking_code, unit_id, agenda_id, title, task_text, basis_text, starts_on, ends_on, depart_from, transport_mode, has_cost, status, current_round, row_version, created_at, created_by, cancel_reason, cancelled_at, cancelled_by, agenda_snapshot)
  ON awcms_ssk_duty_orders TO awcms_worker;
GRANT SELECT (id, tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_at, created_by)
  ON awcms_ssk_duty_order_members TO awcms_worker;
GRANT SELECT (id, tenant_id, duty_order_id, sort_no, place_text, region_code, arrive_on, leave_on, created_at, created_by)
  ON awcms_ssk_duty_order_destinations TO awcms_worker;
GRANT SELECT (id, tenant_id, org_level, version, status, effective_from, created_at, created_by, published_by, published_at)
  ON awcms_ssk_approval_policies TO awcms_worker;
GRANT SELECT (id, tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final, max_wait_work_days)
  ON awcms_ssk_approval_policy_steps TO awcms_worker;
GRANT SELECT (id, tenant_id, duty_order_id, round_no, policy_id, content_sha256, created_at, created_by, changed_sections, snapshot)
  ON awcms_ssk_duty_order_rounds TO awcms_worker;
GRANT SELECT (id, tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state, skip_reason, opened_at, created_at, created_by, planned_holder_id)
  ON awcms_ssk_approval_steps TO awcms_worker;
GRANT SELECT (id, tenant_id, round_id, step_id, decided_by, office_holder_id, decision, reason, content_sha256, created_at, created_by)
  ON awcms_ssk_approval_decisions TO awcms_worker;
GRANT SELECT (id, tenant_id, document_type, version, status, legal_basis, signer_title, effective_from, created_at, created_by, published_by, published_at, body)
  ON awcms_ssk_document_templates TO awcms_worker;
GRANT SELECT (id, tenant_id, unit_id, document_type, year, last_value, pattern, created_at, created_by)
  ON awcms_ssk_number_sequences TO awcms_worker;
GRANT SELECT (id, tenant_id, sequence_id, unit_id, value, formatted, status, void_reason, voided_at, created_at, created_by)
  ON awcms_ssk_document_numbers TO awcms_worker;
