-- `ssk` shared list of funding sources and account codes (issue #260, REQ-079,
-- ADR-SSK-0002). Both were free text on a cost line (`sql/9012`) until the owner decided
-- OD-05: one list for every institution, filled by the administrator of the dinas.
-- Specification: docs/ssk/spec/data-model.yaml. No code of the list is written here.
--
-- What this file makes the DATABASE decide, for every role that can reach the tables:
--
--   1. The kind and the code of an entry never change and no entry is deleted, because
--      cost lines and letters carry a copy of the code. A wrong code is deactivated and
--      the right one is added.
--   2. A request writes the list only when its scope holds a unit of the dinas, so the
--      administrator of another institution is refused here too (TST-079-2). Every SSK
--      user of the tenant reads it. WHICH permission the request came in with is the
--      API's check, as everywhere in this module.
--   3. A NEW cost line takes active codes of the list only (TST-079-3).
--
-- A cost line keeps the text of the code and has no foreign key to the list, so an order
-- that was submitted and a letter that was issued never depend on it (TST-079-4). For the
-- same reason a stored line is not checked again here; the API checks the lines of a
-- draft once more when it is submitted (TST-079-5).
--
-- `awcms_worker` gets nothing: no SSK job reads the list.

-- 1. The list ---------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_budget_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  kind text NOT NULL,
  -- What a cost line copies and the travel order prints.
  code text NOT NULL,
  -- What the author of an order reads next to the code.
  name text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_budget_codes_kind_check
    CHECK (kind IN ('funding_source', 'account_code')),
  -- No longer than the column of a cost line that takes it, and never padded: a line is
  -- compared with the code as it is written.
  CONSTRAINT awcms_ssk_budget_codes_code_check
    CHECK (
      code = btrim(code)
      AND char_length(code)
          BETWEEN 1 AND CASE kind WHEN 'account_code' THEN 40 ELSE 80 END
    ),
  CONSTRAINT awcms_ssk_budget_codes_name_check
    CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
  CONSTRAINT awcms_ssk_budget_codes_status_check
    CHECK (status IN ('active', 'inactive')),
  CONSTRAINT awcms_ssk_budget_codes_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- A code is listed once, inactive entries included. Of codes that differ in letter case
-- only one is active: the same source written twice would split the totals, and a code
-- added in the wrong case can still be deactivated and added as it should be (TST-079-8).
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_budget_codes_code_key
  ON awcms_ssk_budget_codes (tenant_id, kind, code);
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_budget_codes_active_code_key
  ON awcms_ssk_budget_codes (tenant_id, kind, lower(code))
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS awcms_ssk_budget_codes_created_by_idx
  ON awcms_ssk_budget_codes (tenant_id, created_by);

-- 2. Row level security -------------------------------------------------------------------------
ALTER TABLE awcms_ssk_budget_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_budget_codes FORCE ROW LEVEL SECURITY;

CREATE POLICY awcms_ssk_budget_codes_tenant_isolation ON awcms_ssk_budget_codes
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

-- The scope policies are for every role but the export, which has no acting user (as
-- `sql/9027` does for the cost lines); the worker has no grant either.
CREATE POLICY awcms_ssk_budget_codes_scope_read ON awcms_ssk_budget_codes
  AS RESTRICTIVE FOR SELECT TO awcms_app, awcms_worker
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

-- Written in the caller's own name, and only from the dinas. No role holds the permission
-- for every unit, so `ssk.scope_all` opens nothing here.
CREATE POLICY awcms_ssk_budget_codes_scope_insert ON awcms_ssk_budget_codes
  AS RESTRICTIVE FOR INSERT TO awcms_app, awcms_worker
  WITH CHECK (
    created_by = (SELECT awcms_ssk_ctx_actor())
    AND 'dinas' = ANY ((SELECT awcms_ssk_scope_org_levels())::text[])
  );

CREATE POLICY awcms_ssk_budget_codes_scope_update ON awcms_ssk_budget_codes
  AS RESTRICTIVE FOR UPDATE TO awcms_app, awcms_worker
  USING ('dinas' = ANY ((SELECT awcms_ssk_scope_org_levels())::text[]));

-- 3. An entry keeps what it says ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_budget_code_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.id = OLD.id
     AND NEW.tenant_id = OLD.tenant_id
     AND NEW.kind = OLD.kind
     AND NEW.code = OLD.code
     AND NEW.created_at = OLD.created_at
     AND NEW.created_by = OLD.created_by THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'awcms_ssk: [BUDGET_CODE_IMMUTABLE] only the name and the status of an entry change, and an entry is never deleted'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_budget_codes_change_guard
  BEFORE UPDATE OR DELETE ON awcms_ssk_budget_codes
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_budget_code_change();

-- 4. A new cost line takes active codes of the list ------------------------------------------------
-- Reads the list as the caller, who may read all of it. Named to fire after
-- `awcms_ssk_duty_order_cost_lines_child_guard` (`sql/9013`; triggers of one event fire in
-- the order of their names), so a frozen order or another author's is refused for that.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_cost_line_codes()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM awcms_ssk_budget_codes c
       WHERE c.tenant_id = NEW.tenant_id AND c.kind = 'funding_source'
         AND c.code = NEW.funding_source AND c.status = 'active'
     )
     OR (
       NEW.account_code IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM awcms_ssk_budget_codes c
         WHERE c.tenant_id = NEW.tenant_id AND c.kind = 'account_code'
           AND c.code = NEW.account_code AND c.status = 'active'
       )
     ) THEN
    RAISE EXCEPTION 'awcms_ssk: [BUDGET_CODE_NOT_LISTED] cost line % names a code that is not an active entry of the shared list',
      NEW.line_no
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_order_cost_lines_code_guard
  BEFORE INSERT ON awcms_ssk_duty_order_cost_lines
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_cost_line_codes();

-- 5. Privileges --------------------------------------------------------------------------------------
REVOKE ALL ON awcms_ssk_budget_codes FROM PUBLIC;
REVOKE ALL ON awcms_ssk_budget_codes FROM awcms_worker;
REVOKE ALL ON awcms_ssk_budget_codes FROM awcms_app;

GRANT SELECT, INSERT, UPDATE ON awcms_ssk_budget_codes TO awcms_app;

-- The exit export carries the list next to the cost lines, whose codes it explains
-- (`domain/exit-tables.ts`).
GRANT SELECT (id, tenant_id, kind, code, name, status, created_at, created_by, row_version)
  ON awcms_ssk_budget_codes TO awcms_ssk_export;
