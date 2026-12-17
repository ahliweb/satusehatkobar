-- `ssk` master data policies and guard triggers (issue S1/03, ADR-SSK-0002).
--
-- Rules written here, each one a second copy of a rule the API checks first
-- (docs/ssk/access-control.md section 1, layer 4):
--
--   * WRITE scope on units, office holders and work areas (REQ-030, REQ-031,
--     REQ-039): the acting user may write only where the scope of the permission
--     of the operation reaches. The request opens its actor context with that
--     permission (`ssk.units.manage`, `ssk.office_holders.assign`,
--     `ssk.office_holders.revoke`), so `ssk.scope_units` and `ssk.scope_all` mean
--     "what this write may touch". READ stays as `sql/9002` made it: any acting
--     user of the tenant reads units and holders (their names appear on duty
--     orders); the API narrows each list to the scope of its read permission.
--   * The hierarchy of units (REQ-038, ALG-007): the parent kind must be one the
--     spec allows, the level and the institution are derived, a unit never joins
--     a cyclic office tree, and the identity of a unit never changes.
--   * The register of office holders (REQ-031, THR-003): a term is written once
--     and only ever ends, by revocation; the other columns never change.
--   * Work areas (REQ-039, ALG-007 steps 4 and 5): a pustu or poskesdes serves
--     only villages of its parent puskesmas, and a puskesmas cannot drop a
--     village a child still serves. One puskesmas per village is the partial
--     unique index of `sql/9004`.
--
-- Guard failures carry a stable tag in the message, in square brackets, that the
-- API maps to the contract's error code.

-- 1. The unit kinds and what the spec says about them -----------------------------
-- A copy of `docs/ssk/spec/organization.yaml` `unit_kinds` (id, org_level,
-- is_institution, parents, service_area). `tests/ssk-organization.test.ts` holds
-- the spec equal to the TypeScript constant and the integration test holds this
-- function equal to it. A new kind is a new migration that replaces this function.
CREATE OR REPLACE FUNCTION awcms_ssk_unit_kind_rules()
RETURNS TABLE (
  unit_kind text,
  org_level text,
  is_institution boolean,
  parents text[],
  service_area text
)
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT * FROM (VALUES
    ('dinas', 'dinas', true, ARRAY[]::text[], 'none'),
    ('sekretariat', 'dinas', false, ARRAY['dinas'], 'none'),
    ('subbagian', 'dinas', false, ARRAY['sekretariat'], 'none'),
    ('bidang', 'dinas', false, ARRAY['dinas'], 'none'),
    ('puskesmas', 'puskesmas', true, ARRAY['dinas'], 'desa'),
    ('tata_usaha_puskesmas', 'puskesmas', false, ARRAY['puskesmas'], 'none'),
    ('klaster', 'puskesmas', false, ARRAY['puskesmas'], 'none'),
    ('pustu', 'puskesmas', false, ARRAY['puskesmas'], 'desa'),
    ('poskesdes', 'puskesmas', false, ARRAY['puskesmas'], 'desa'),
    ('rumah_sakit', 'rumah_sakit', true, ARRAY['dinas'], 'none'),
    ('subbagian_tu_rs', 'rumah_sakit', false, ARRAY['rumah_sakit'], 'none'),
    ('seksi_rs', 'rumah_sakit', false, ARRAY['rumah_sakit'], 'none'),
    ('instalasi_farmasi', 'uptd', true, ARRAY['dinas'], 'none'),
    ('laboratorium_kesehatan', 'uptd', true, ARRAY['dinas'], 'none'),
    ('subbagian_tu_uptd', 'uptd', false,
     ARRAY['instalasi_farmasi', 'laboratorium_kesehatan'], 'none')
  ) AS t (unit_kind, org_level, is_institution, parents, service_area)
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_unit_kind_rules() TO awcms_app;

-- 2. Write scope policies ----------------------------------------------------------
-- The scope policies of `sql/9002` on units and office holders are FOR ALL and
-- open to every acting user. They are replaced by one policy per command: the
-- same read rule, and a write rule that follows the scope of the operation.
DROP POLICY IF EXISTS awcms_ssk_units_scope ON awcms_ssk_units;
DROP POLICY IF EXISTS awcms_ssk_office_holders_scope ON awcms_ssk_office_holders;

CREATE POLICY awcms_ssk_units_scope_read ON awcms_ssk_units
  AS RESTRICTIVE FOR SELECT
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

-- A new unit is written under a parent office. The scope settings carry the
-- OFFICES of the units in scope (`ssk.scope_unit_offices`), so the policy does not
-- read the units table it protects (a policy that reads its own table is refused).
-- A unit with no parent office is a top unit: only the all-units scope writes it.
CREATE POLICY awcms_ssk_units_scope_insert ON awcms_ssk_units
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND created_by = (SELECT awcms_ssk_ctx_actor())
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR (
        SELECT o.parent_office_id
        FROM awcms_offices o
        WHERE o.tenant_id = awcms_ssk_units.tenant_id
          AND o.id = awcms_ssk_units.office_id
      ) IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_unit_offices')))
    )
  );

CREATE POLICY awcms_ssk_units_scope_update ON awcms_ssk_units
  AS RESTRICTIVE FOR UPDATE
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

CREATE POLICY awcms_ssk_office_holders_scope_read ON awcms_ssk_office_holders
  AS RESTRICTIVE FOR SELECT
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

CREATE POLICY awcms_ssk_office_holders_scope_insert ON awcms_ssk_office_holders
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND created_by = (SELECT awcms_ssk_ctx_actor())
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

CREATE POLICY awcms_ssk_office_holders_scope_update ON awcms_ssk_office_holders
  AS RESTRICTIVE FOR UPDATE
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

CREATE POLICY awcms_ssk_unit_service_areas_tenant_isolation
  ON awcms_ssk_unit_service_areas
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_unit_service_areas_scope_read
  ON awcms_ssk_unit_service_areas
  AS RESTRICTIVE FOR SELECT
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

CREATE POLICY awcms_ssk_unit_service_areas_scope_insert
  ON awcms_ssk_unit_service_areas
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND created_by = (SELECT awcms_ssk_ctx_actor())
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

CREATE POLICY awcms_ssk_unit_service_areas_scope_delete
  ON awcms_ssk_unit_service_areas
  AS RESTRICTIVE FOR DELETE
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

-- 3. Units: hierarchy and identity (ALG-007 steps 1 to 3) ---------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_unit_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_rule record;
  v_parent_office uuid;
  v_parent_kind text;
  v_parent_institution uuid;
  v_current uuid;
  v_depth integer := 0;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- The identity of a unit never changes: a unit that moves to another parent or
    -- institution is deactivated and registered again (ALG-007 step 3).
    IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id
       OR NEW.office_id <> OLD.office_id
       OR NEW.institution_office_id <> OLD.institution_office_id
       OR NEW.unit_kind <> OLD.unit_kind
       OR NEW.org_level <> OLD.org_level
       OR NEW.created_by <> OLD.created_by
       OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION
        'awcms_ssk: [UNIT_IDENTITY_IMMUTABLE] the office, kind, level, institution and creator of a unit cannot change'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  SELECT r.org_level, r.is_institution, r.parents
    INTO v_rule
  FROM awcms_ssk_unit_kind_rules() r
  WHERE r.unit_kind = NEW.unit_kind;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [UNKNOWN_UNIT_KIND] unit kind % is not in the organisation spec',
      NEW.unit_kind
      USING ERRCODE = '23514';
  END IF;

  -- No cycle in the office tree above the new unit. The platform's office table
  -- does not forbid one, and a unit must not join it.
  v_current := NEW.office_id;
  LOOP
    SELECT o.parent_office_id INTO v_current
    FROM awcms_offices o
    WHERE o.tenant_id = NEW.tenant_id AND o.id = v_current;

    EXIT WHEN v_current IS NULL;

    v_depth := v_depth + 1;

    IF v_current = NEW.office_id OR v_depth > 32 THEN
      RAISE EXCEPTION 'awcms_ssk: [HIERARCHY_CYCLE] the office tree above this unit contains a cycle'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  SELECT o.parent_office_id INTO v_parent_office
  FROM awcms_offices o
  WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.office_id;

  IF v_parent_office IS NOT NULL THEN
    SELECT u.unit_kind, u.institution_office_id
      INTO v_parent_kind, v_parent_institution
    FROM awcms_ssk_units u
    WHERE u.tenant_id = NEW.tenant_id AND u.office_id = v_parent_office;
  END IF;

  -- A top unit sits under no other unit; every other kind needs a parent unit of
  -- an allowed kind.
  IF cardinality(v_rule.parents) = 0 THEN
    IF v_parent_kind IS NOT NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [PARENT_NOT_ALLOWED] a % cannot sit under another unit', NEW.unit_kind
        USING ERRCODE = '23514', DETAIL = '';
    END IF;
  ELSIF v_parent_kind IS NULL OR NOT (v_parent_kind = ANY (v_rule.parents)) THEN
    RAISE EXCEPTION 'awcms_ssk: [PARENT_NOT_ALLOWED] a % cannot sit under %',
      NEW.unit_kind, coalesce(v_parent_kind, 'an office that is not a unit')
      USING ERRCODE = '23514', DETAIL = array_to_string(v_rule.parents, ',');
  END IF;

  -- Derived, not taken from the writer (ALG-007 step 2).
  NEW.org_level := v_rule.org_level;
  NEW.institution_office_id :=
    CASE WHEN v_rule.is_institution THEN NEW.office_id ELSE v_parent_institution END;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_units_write_guard
  BEFORE INSERT OR UPDATE ON awcms_ssk_units
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_unit_write();

-- 4. Office holders: a term is written once and only ever ends ------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_office_holder_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
BEGIN
  IF NEW.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'awcms_ssk: [HOLDER_REVOKED_ON_INSERT] a term is written open and ended later by revocation'
      USING ERRCODE = '23514';
  END IF;

  SELECT u.status INTO v_status
  FROM awcms_ssk_units u
  WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.unit_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [UNIT_NOT_FOUND] the unit of an office holder is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  IF v_status <> 'active' THEN
    RAISE EXCEPTION 'awcms_ssk: [UNIT_INACTIVE] an inactive unit takes no new office holder'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_office_holders_insert_guard
  BEFORE INSERT ON awcms_ssk_office_holders
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_office_holder_insert();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_office_holder_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  -- The only change a term allows is its early end: `revoked_at` and
  -- `revoke_reason` set together, once. Every other column is the record of what
  -- the decree said (THR-003).
  IF (to_jsonb(NEW) - 'revoked_at' - 'revoke_reason')
     IS DISTINCT FROM (to_jsonb(OLD) - 'revoked_at' - 'revoke_reason') THEN
    RAISE EXCEPTION 'awcms_ssk: [HOLDER_IMMUTABLE] only the early end of an office holder term can change'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL THEN
    RAISE EXCEPTION 'awcms_ssk: [HOLDER_STATE] a term can be ended early once, and never reopened'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_office_holders_update_guard
  BEFORE UPDATE ON awcms_ssk_office_holders
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_office_holder_update();

-- 5. Work areas (ALG-007 steps 4 and 5) -------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_service_area_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_kind text;
  v_office uuid;
  v_service text;
  v_institution boolean;
  v_parent_unit uuid;
BEGIN
  SELECT u.unit_kind, u.office_id INTO v_kind, v_office
  FROM awcms_ssk_units u
  WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.unit_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [UNIT_NOT_FOUND] the unit of a work area is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  SELECT r.service_area, r.is_institution INTO v_service, v_institution
  FROM awcms_ssk_unit_kind_rules() r
  WHERE r.unit_kind = v_kind;

  IF v_service IS DISTINCT FROM 'desa' THEN
    RAISE EXCEPTION 'awcms_ssk: [NO_SERVICE_AREA] a % has no work area', v_kind
      USING ERRCODE = '23514';
  END IF;

  NEW.unit_kind := v_kind;

  -- A unit that serves villages but is not an institution (pustu, poskesdes)
  -- serves only villages of the puskesmas above it.
  IF NOT v_institution THEN
    SELECT pu.id INTO v_parent_unit
    FROM awcms_offices o
    JOIN awcms_ssk_units pu
      ON pu.tenant_id = o.tenant_id AND pu.office_id = o.parent_office_id
    WHERE o.tenant_id = NEW.tenant_id AND o.id = v_office
      AND pu.unit_kind = 'puskesmas';

    IF v_parent_unit IS NULL OR NOT EXISTS (
      SELECT 1 FROM awcms_ssk_unit_service_areas a
      WHERE a.tenant_id = NEW.tenant_id AND a.unit_id = v_parent_unit
        AND a.village_code = NEW.village_code
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [OUTSIDE_PARENT_AREA] village % is not served by the parent puskesmas',
        NEW.village_code
        USING ERRCODE = '23514', DETAIL = NEW.village_code;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_unit_service_areas_insert_guard
  BEFORE INSERT ON awcms_ssk_unit_service_areas
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_service_area_insert();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_service_area_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  -- A puskesmas cannot drop a village that a pustu or poskesdes below it serves.
  IF OLD.unit_kind = 'puskesmas' AND EXISTS (
    SELECT 1
    FROM awcms_ssk_units pu
    JOIN awcms_offices co
      ON co.tenant_id = pu.tenant_id AND co.parent_office_id = pu.office_id
    JOIN awcms_ssk_units cu
      ON cu.tenant_id = co.tenant_id AND cu.office_id = co.id
    JOIN awcms_ssk_unit_service_areas ca
      ON ca.tenant_id = cu.tenant_id AND ca.unit_id = cu.id
    WHERE pu.tenant_id = OLD.tenant_id AND pu.id = OLD.unit_id
      AND ca.village_code = OLD.village_code
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [AREA_IN_USE_BY_CHILD] village % is still served by a unit below this puskesmas',
      OLD.village_code
      USING ERRCODE = '23514', DETAIL = OLD.village_code;
  END IF;

  RETURN OLD;
END;
$$;

CREATE TRIGGER awcms_ssk_unit_service_areas_delete_guard
  BEFORE DELETE ON awcms_ssk_unit_service_areas
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_service_area_delete();

-- Rows are inserted and deleted, never edited (the UPDATE privilege is revoked in
-- `sql/9004`; this is the second layer).
CREATE TRIGGER awcms_ssk_unit_service_areas_no_update
  BEFORE UPDATE ON awcms_ssk_unit_service_areas
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_mutation();
