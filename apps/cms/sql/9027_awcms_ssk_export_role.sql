-- `ssk` exit export under a database role of its own (ADR-SSK-0016, option B; OD-27).
-- Builds on `sql/9026`, which made `awcms_worker` the seat of the export and stays as applied.
--
-- The owner decided that the exit export (`bun run ssk:export`, EXIT-001) carries the
-- costs and the full employee numbers. Letting `awcms_worker` read them would let every
-- background job read them, so the export gets a role of its own and the worker gives
-- back what only the export used:
--
--   1. `awcms_ssk_export`: no superuser, no BYPASSRLS, in no other role, and NOLOGIN.
--      The operator gives it a login for one export and takes it back right after
--      (`docs/ssk/penerapan.md` section 14).
--   2. The scope policies of the cost lines and of the round parts named no role, so they
--      applied to every role and asked for an acting user. A role without one would read
--      zero rows and no error. They now name the request role and the worker: the export
--      role reads under tenant isolation. For the worker the wall is the missing grant;
--      the policy only stops a grant made by accident, because a session can name an
--      acting user itself.
--   3. The export role reads the columns of `domain/exit-tables.ts`, column by column, plus
--      what it needs to check that the tenant is active and that the operator is an active
--      user of it. `awcms_ssk_staff_positions` stays closed.
--   4. It writes audit rows of the export and nothing else, and the database refuses a
--      `started` or `finished` row that does not name such an operator (REQ-036).
--   5. `awcms_worker` keeps the columns that `ssk:files:scan` and `ssk:metrics:check` read
--      (`domain/database-grants.ts`). It loses the letters' content among others. This
--      covers the tables of this module: the employee number in `awcms_hr_employments`
--      stays readable for it (`sql/280`).
--
-- What this does not do: whoever holds the login of the export role can set the tenant of
-- any export. That is why the login exists only while an export runs.
--
-- No explicit BEGIN/COMMIT: the migration runner wraps each file.

-- 1. The role --------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = 'awcms_ssk_export'
  ) THEN
    CREATE ROLE awcms_ssk_export
      NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

COMMENT ON ROLE awcms_ssk_export IS
  'Role of the exit export bun run ssk:export only (ADR-SSK-0016): reads the exported columns of one tenant, costs and full employee numbers included, and writes its own audit rows. Ships NOLOGIN; the operator grants LOGIN for one export and removes it right after.';

GRANT USAGE ON SCHEMA public TO awcms_ssk_export;

-- 2. The two policies name the roles they hold back ------------------------------------------
ALTER POLICY awcms_ssk_duty_order_cost_lines_scope
  ON awcms_ssk_duty_order_cost_lines TO awcms_app, awcms_worker;
ALTER POLICY awcms_ssk_duty_order_round_parts_scope_read
  ON awcms_ssk_duty_order_round_parts TO awcms_app, awcms_worker;

-- 3. What the export role reads --------------------------------------------------------------
GRANT SELECT (id, tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, letterhead_address, letterhead_contact, logo_media_id, status, created_at, created_by, row_version, service_area_version)
  ON awcms_ssk_units TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, unit_id, unit_kind, village_code, region_dataset_id, created_at, created_by)
  ON awcms_ssk_unit_service_areas TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref, effective_from, effective_to, revoked_at, revoke_reason, created_at, created_by)
  ON awcms_ssk_office_holders TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, unit_id, title, description, starts_at, ends_at, location_text, region_code, region_dataset_id, status, row_version, created_at, created_by)
  ON awcms_ssk_agendas TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, agenda_id, from_status, to_status, reason, created_at, created_by)
  ON awcms_ssk_agenda_events TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, tracking_code, unit_id, agenda_id, title, task_text, basis_text, starts_on, ends_on, depart_from, transport_mode, has_cost, status, current_round, row_version, created_at, created_by, cancel_reason, cancelled_at, cancelled_by, agenda_snapshot)
  ON awcms_ssk_duty_orders TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_at, created_by)
  ON awcms_ssk_duty_order_members TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, duty_order_id, sort_no, place_text, region_code, arrive_on, leave_on, created_at, created_by)
  ON awcms_ssk_duty_order_destinations TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, duty_order_id, line_no, member_id, component, funding_source, account_code, quantity, unit_label, unit_price, amount, created_at, created_by)
  ON awcms_ssk_duty_order_cost_lines TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, org_level, version, status, effective_from, created_at, created_by, published_by, published_at)
  ON awcms_ssk_approval_policies TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final, max_wait_work_days)
  ON awcms_ssk_approval_policy_steps TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, duty_order_id, round_no, policy_id, content_sha256, created_at, created_by, changed_sections, snapshot)
  ON awcms_ssk_duty_order_rounds TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, round_id, duty_order_id, part_kind, created_at, created_by, content)
  ON awcms_ssk_duty_order_round_parts TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state, skip_reason, opened_at, created_at, created_by, planned_holder_id)
  ON awcms_ssk_approval_steps TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, round_id, step_id, decided_by, office_holder_id, decision, reason, content_sha256, created_at, created_by)
  ON awcms_ssk_approval_decisions TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, document_type, version, status, legal_basis, signer_title, effective_from, created_at, created_by, published_by, published_at, body)
  ON awcms_ssk_document_templates TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, unit_id, document_type, year, last_value, pattern, created_at, created_by)
  ON awcms_ssk_number_sequences TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, sequence_id, unit_id, value, formatted, status, void_reason, voided_at, created_at, created_by)
  ON awcms_ssk_document_numbers TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, duty_order_id, round_id, document_type, member_id, number_id, template_id, content_sha256, dated_on, issuance_mode, verification_code, status, revoke_reason, created_at, created_by, revoked_by, revoked_at, content_snapshot)
  ON awcms_ssk_documents TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, document_id, document_content_sha256, storage_key, file_sha256, byte_size, file_kind, scan_status, superseded_at, created_at, created_by, scanned_at, scan_reason)
  ON awcms_ssk_document_files TO awcms_ssk_export;

-- Is the tenant active, and is the operator an active user of it?
GRANT SELECT (id, status)
  ON awcms_tenants TO awcms_ssk_export;
GRANT SELECT (id, tenant_id, status, principal_kind)
  ON awcms_tenant_users TO awcms_ssk_export;

-- 4. The audit rows of the export ------------------------------------------------------------
GRANT INSERT (tenant_id, actor_tenant_user_id, actor_tenant_id, delegated_grant_id, module_key, action, resource_type, resource_id, severity, message, attributes, correlation_id)
  ON awcms_audit_events TO awcms_ssk_export;

DROP POLICY IF EXISTS awcms_audit_events_ssk_export_insert
  ON awcms_audit_events;

CREATE POLICY awcms_audit_events_ssk_export_insert
  ON awcms_audit_events
  AS RESTRICTIVE
  FOR INSERT
  TO awcms_ssk_export
  WITH CHECK (
    module_key = 'ssk'
    AND resource_type = 'ssk_export'
    AND actor_tenant_id IS NULL
    AND delegated_grant_id IS NULL
    AND (
      -- An export refused because its operator is not valid names nobody.
      (action = 'ssk.export.failed' AND actor_tenant_user_id IS NULL)
      OR (
        action IN ('ssk.export.started', 'ssk.export.finished', 'ssk.export.failed')
        AND EXISTS (
          SELECT 1 FROM awcms_tenant_users u
          WHERE u.tenant_id = awcms_audit_events.tenant_id
            AND u.id = awcms_audit_events.actor_tenant_user_id
            AND u.status = 'active'
            AND u.principal_kind = 'user'
        )
      )
    )
  );

-- 5. The worker gives back what only the export used -----------------------------------------
-- Revoking SELECT on a table also revokes every column grant on it (`sql/9025`, `sql/9026`).
-- One table per statement, the form the replay of all grants can read (`sql/156`).
REVOKE SELECT ON awcms_ssk_units FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_unit_service_areas FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_office_holders FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_agendas FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_agenda_events FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_duty_orders FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_duty_order_members FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_duty_order_destinations FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_approval_policies FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_approval_policy_steps FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_duty_order_rounds FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_approval_steps FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_approval_decisions FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_document_templates FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_number_sequences FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_document_numbers FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_documents FROM awcms_worker;
REVOKE SELECT ON awcms_ssk_document_files FROM awcms_worker;

GRANT SELECT (id, tenant_id, status, current_round)
  ON awcms_ssk_duty_orders TO awcms_worker;
GRANT SELECT (id, tenant_id, round_no, policy_id)
  ON awcms_ssk_duty_order_rounds TO awcms_worker;
GRANT SELECT (tenant_id, round_id, duty_order_id, step_no, state, opened_at)
  ON awcms_ssk_approval_steps TO awcms_worker;
GRANT SELECT (tenant_id, policy_id, step_no, max_wait_work_days)
  ON awcms_ssk_approval_policy_steps TO awcms_worker;
GRANT SELECT (id, tenant_id, status)
  ON awcms_ssk_document_numbers TO awcms_worker;
GRANT SELECT (id, tenant_id, number_id, status)
  ON awcms_ssk_documents TO awcms_worker;
GRANT SELECT (id, tenant_id, document_id, document_content_sha256, storage_key, file_sha256, scan_status, superseded_at, created_at)
  ON awcms_ssk_document_files TO awcms_worker;
