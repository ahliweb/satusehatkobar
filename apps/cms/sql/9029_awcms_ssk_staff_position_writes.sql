-- `ssk` staff positions become writable (issue #249, REQ-078, ADR-SSK-0004): the
-- rank, the position and the travel class of an employee, recorded by the
-- administrator of the institution the person works in. The table is `sql/9012`; its
-- first policies are `sql/9013`.
--
-- What this file makes the DATABASE decide, for every role that can reach the table:
--
--   1. What a position says never changes. A row is written open for the days it
--      covers and only ever ends: it is closed on an earlier day, because a later
--      position begins there, or voided once, because another entry replaced it. A
--      voided row stays, and no longer blocks the days it covered. No row is deleted.
--   2. A request records a position in its own name, for the unit the person works
--      in now, and only when that unit is in the scope of the request. So the
--      administrator of another institution is refused here too (TST-078-4), and
--      after a transfer the new institution closes what the old one recorded.
--   3. Of a person of another institution, whoever sees an order reads the history of
--      its executors, as before, and the position in force of its signer: an acting
--      head sent by the dinas (TST-078-7). The other officials who approved the order,
--      and the past of the signer, stay closed.
--
-- The scope is the units of the request, as in `sql/9005`. WHICH permission the
-- request came in with is the API's check: inside one institution it is the API that
-- keeps an employee from writing, or from listing the travel class of a colleague.
--
-- "Which row is in force" is the application's rule, in one place
-- (`application/staff-position-rule.ts`): not voided, covering the day, and recorded
-- for the unit the person works in now.

-- 1. A row can be voided --------------------------------------------------------------------
ALTER TABLE awcms_ssk_staff_positions
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid;

ALTER TABLE awcms_ssk_staff_positions
  ADD CONSTRAINT awcms_ssk_staff_positions_void_check
    CHECK ((voided_at IS NULL) = (voided_by IS NULL)),
  ADD CONSTRAINT awcms_ssk_staff_positions_voided_by_fkey
    FOREIGN KEY (tenant_id, voided_by)
    REFERENCES awcms_tenant_users (tenant_id, id);

CREATE INDEX IF NOT EXISTS awcms_ssk_staff_positions_voided_by_idx
  ON awcms_ssk_staff_positions (tenant_id, voided_by)
  WHERE voided_by IS NOT NULL;

-- One position per person on any day, among the rows that count.
ALTER TABLE awcms_ssk_staff_positions
  DROP CONSTRAINT awcms_ssk_staff_positions_overlap_excl;

ALTER TABLE awcms_ssk_staff_positions
  ADD CONSTRAINT awcms_ssk_staff_positions_overlap_excl
    EXCLUDE USING gist (
      tenant_id WITH =,
      employment_id WITH =,
      daterange(effective_from, effective_to, '[)') WITH &&
    ) WHERE (voided_at IS NULL);

-- 2. The unit a person works in now -----------------------------------------------------------
-- The unit of the open term of an employment that has not ended; NULL when the person
-- left or works at an office that is not a unit.
CREATE OR REPLACE FUNCTION awcms_ssk_employment_unit(
  p_tenant uuid,
  p_employment uuid
)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT u.id
  FROM awcms_hr_employments e
  JOIN awcms_hr_employment_terms t
    ON t.tenant_id = e.tenant_id AND t.employment_id = e.id
   AND t.effective_to IS NULL AND t.status <> 'terminated'
  JOIN awcms_ssk_units u
    ON u.tenant_id = t.tenant_id AND u.office_id = t.office_id
  WHERE e.tenant_id = p_tenant AND e.id = p_employment
    AND e.deleted_at IS NULL AND e.terminated_on IS NULL
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_employment_unit(uuid, uuid) TO awcms_app;

-- 3. Policies: one per command, in place of the read-only one -----------------------------------
DROP POLICY IF EXISTS awcms_ssk_staff_positions_scope ON awcms_ssk_staff_positions;

-- Readable: the positions recorded for a unit in scope, those of a person who works in
-- one now, those of an executor of an order the caller sees, and the caller's own.
-- Of the signer of an ST only the one that covers today: the holder who approved the
-- FINAL step of an order the caller sees (`findStSigner`). A travel order prints no
-- rank of its signer, so nothing opens that position.
CREATE POLICY awcms_ssk_staff_positions_scope_read ON awcms_ssk_staff_positions
  AS RESTRICTIVE FOR SELECT
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR awcms_ssk_employment_unit(tenant_id, employment_id)
         IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR EXISTS (
        SELECT 1 FROM awcms_ssk_duty_order_members m
        WHERE m.tenant_id = awcms_ssk_staff_positions.tenant_id
          AND m.employment_id = awcms_ssk_staff_positions.employment_id
      )
      OR EXISTS (
        SELECT 1 FROM awcms_hr_employments e
        WHERE e.tenant_id = awcms_ssk_staff_positions.tenant_id
          AND e.id = awcms_ssk_staff_positions.employment_id
          AND e.tenant_user_id = (SELECT awcms_ssk_ctx_actor())
      )
      OR (
        voided_at IS NULL
        AND effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date
        AND (effective_to IS NULL
             OR effective_to > (now() AT TIME ZONE 'Asia/Jakarta')::date)
        AND EXISTS (
          -- The policies of the decisions, the steps and the rounds show the rows of a
          -- visible order only.
          SELECT 1
          FROM awcms_hr_employments e
          JOIN awcms_ssk_office_holders h
            ON h.tenant_id = e.tenant_id AND h.tenant_user_id = e.tenant_user_id
          JOIN awcms_ssk_approval_decisions d
            ON d.tenant_id = h.tenant_id AND d.office_holder_id = h.id
          JOIN awcms_ssk_approval_steps s
            ON s.tenant_id = d.tenant_id AND s.id = d.step_id
          JOIN awcms_ssk_duty_order_rounds r
            ON r.tenant_id = s.tenant_id AND r.id = s.round_id
          JOIN awcms_ssk_approval_policy_steps ps
            ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
           AND ps.step_no = s.step_no
          WHERE e.tenant_id = awcms_ssk_staff_positions.tenant_id
            AND e.id = awcms_ssk_staff_positions.employment_id
            AND e.deleted_at IS NULL AND e.terminated_on IS NULL
            AND d.decision = 'approve' AND ps.is_final
        )
      )
    )
  );

CREATE POLICY awcms_ssk_staff_positions_scope_insert ON awcms_ssk_staff_positions
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND created_by = (SELECT awcms_ssk_ctx_actor())
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

-- A row is ended by the institution the person works in NOW, not by the one that
-- recorded it.
CREATE POLICY awcms_ssk_staff_positions_scope_update ON awcms_ssk_staff_positions
  AS RESTRICTIVE FOR UPDATE
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR awcms_ssk_employment_unit(tenant_id, employment_id)
         IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR awcms_ssk_employment_unit(tenant_id, employment_id)
         IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

-- The FOR ALL policy that went also stood in the way of a DELETE. The missing grant
-- refuses one today; this refuses it if a later grant is wider than it should be.
CREATE POLICY awcms_ssk_staff_positions_no_delete ON awcms_ssk_staff_positions
  AS RESTRICTIVE FOR DELETE TO awcms_app
  USING (false);

-- 4. Guards -----------------------------------------------------------------------------------
-- The application checks the same rules first, so a refusal here means a writer that
-- went around it. A write with no acting user (a migration, a seed, the owner loading
-- the history of a person) is not bound to the unit of today; row level security
-- refuses it for every role it binds.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_staff_position_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'awcms_ssk: [POSITION_VOID_ON_INSERT] a position is written in force and voided later'
      USING ERRCODE = '23514';
  END IF;

  IF awcms_ssk_ctx_actor() IS NOT NULL
     AND NEW.unit_id IS DISTINCT FROM
         awcms_ssk_employment_unit(NEW.tenant_id, NEW.employment_id) THEN
    RAISE EXCEPTION 'awcms_ssk: [POSITION_UNIT_MISMATCH] a position is recorded for the unit the person works in now'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_staff_positions_insert_guard
  BEFORE INSERT ON awcms_ssk_staff_positions
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_staff_position_insert();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_staff_position_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
BEGIN
  IF (to_jsonb(NEW) - 'effective_to' - 'voided_at' - 'voided_by')
     IS DISTINCT FROM (to_jsonb(OLD) - 'effective_to' - 'voided_at' - 'voided_by') THEN
    RAISE EXCEPTION 'awcms_ssk: [POSITION_IMMUTABLE] a recorded position never changes, it only ends'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'awcms_ssk: [POSITION_STATE] a voided position never changes'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.voided_at IS NOT NULL THEN
    IF NEW.effective_to IS DISTINCT FROM OLD.effective_to THEN
      RAISE EXCEPTION 'awcms_ssk: [POSITION_STATE] a position is voided as it was recorded'
        USING ERRCODE = '55000';
    END IF;

    IF v_actor IS NOT NULL
       AND (NEW.voided_by IS DISTINCT FROM v_actor
            OR NEW.voided_at IS DISTINCT FROM now()) THEN
      RAISE EXCEPTION 'awcms_ssk: [POSITION_STATE] a position is voided now, in the name of the acting user'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.effective_to IS NULL
     OR (OLD.effective_to IS NOT NULL AND NEW.effective_to >= OLD.effective_to) THEN
    RAISE EXCEPTION 'awcms_ssk: [POSITION_STATE] a position only ends earlier'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_staff_positions_update_guard
  BEFORE UPDATE ON awcms_ssk_staff_positions
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_staff_position_update();

-- 5. Privileges ---------------------------------------------------------------------------------
-- No DELETE: a position ends or is voided. Table-level UPDATE, as the other SSK tables
-- hold it: the guard above freezes every column but the end and the void. The worker
-- and the export role still get nothing.
GRANT INSERT, UPDATE ON awcms_ssk_staff_positions TO awcms_app;
