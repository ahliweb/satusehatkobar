-- `ssk`: where an employee works, and whether they still do, follows the term that
-- covers today (issue #254, ALG-007 item 6; REQ-033, REQ-007, REQ-078).
--
-- The personnel module (`sql/176`) takes a transfer or an ending ahead of its day. It
-- then closes the running term and writes the next one at once, and a trigger stamps
-- `terminated_on`. The three rules below looked for the term without an end and for an
-- empty `terminated_on`. So a transfer planned for next week counted at once, and a
-- person whose last day was next week could not be an executor any more.
--
-- The application holds the same rule in `application/employment-today.ts`. No table, no
-- row and no privilege changes.

-- 1. The unit a person works in today (first: `sql/9029`) -----------------------------------------
-- NULL before the first day, from the day of an ending, and at an office that is not a unit.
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
   AND t.status <> 'terminated'
   AND t.effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date
   AND (t.effective_to IS NULL
        OR t.effective_to > (now() AT TIME ZONE 'Asia/Jakarta')::date)
  JOIN awcms_ssk_units u
    ON u.tenant_id = t.tenant_id AND u.office_id = t.office_id
  WHERE e.tenant_id = p_tenant AND e.id = p_employment
    AND e.deleted_at IS NULL
    AND e.hired_on <= (now() AT TIME ZONE 'Asia/Jakarta')::date
    AND (e.terminated_on IS NULL
         OR e.terminated_on > (now() AT TIME ZONE 'Asia/Jakarta')::date)
$$;

-- 2. Who may be written as an executor (first: `sql/9013`) ----------------------------------------
-- The body of `sql/9013` with one condition changed: the employment covers today. One that
-- ends later still counts, one that begins later does not yet.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_duty_order_child()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_tenant uuid;
  v_order uuid;
  v_status text;
  v_creator uuid;
  v_starts date;
  v_ends date;
  v_employment_active boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_tenant := OLD.tenant_id;
    v_order := OLD.duty_order_id;
  ELSE
    v_tenant := NEW.tenant_id;
    v_order := NEW.duty_order_id;
  END IF;

  SELECT d.status, d.created_by, d.starts_on, d.ends_on
  INTO v_status, v_creator, v_starts, v_ends
  FROM awcms_ssk_duty_orders d
  WHERE d.tenant_id = v_tenant AND d.id = v_order;

  IF NOT FOUND THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;

    RETURN NEW;
  END IF;

  IF v_actor IS NOT NULL THEN
    IF v_status NOT IN ('draft', 'returned') THEN
      RAISE EXCEPTION 'awcms_ssk: [CONTENT_FROZEN] only a draft or returned duty order changes its content'
        USING ERRCODE = '55000';
    END IF;

    IF v_actor IS DISTINCT FROM v_creator THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator changes a duty order'
        USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'INSERT' THEN
      IF NEW.created_by IS DISTINCT FROM v_actor THEN
        RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] a row is written in the name of its creator only'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'awcms_ssk_duty_order_destinations' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.arrive_on < v_starts OR NEW.leave_on > v_ends THEN
        RAISE EXCEPTION 'awcms_ssk: [DESTINATION_OUT_OF_RANGE] a destination lies outside the dates of the duty order'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  IF TG_TABLE_NAME = 'awcms_ssk_duty_order_members' THEN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.duty_order_id IS DISTINCT FROM OLD.duty_order_id
         OR NEW.employment_id IS DISTINCT FROM OLD.employment_id
         OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'awcms_ssk: [MEMBER_IMMUTABLE] only the lead mark and the order of an executor change'
          USING ERRCODE = '55000';
      END IF;
    END IF;

    IF TG_OP = 'INSERT' AND v_actor IS NOT NULL THEN
      SELECT (e.deleted_at IS NULL
              AND e.hired_on <= (now() AT TIME ZONE 'Asia/Jakarta')::date
              AND (e.terminated_on IS NULL
                   OR e.terminated_on > (now() AT TIME ZONE 'Asia/Jakarta')::date))
      INTO v_employment_active
      FROM awcms_hr_employments e
      WHERE e.tenant_id = NEW.tenant_id AND e.id = NEW.employment_id;

      IF v_employment_active IS DISTINCT FROM true THEN
        RAISE EXCEPTION 'awcms_ssk: [MEMBER_NOT_ACTIVE] an executor is a person with an active employment'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

-- 3. Whose position is readable (first: `sql/9029`) -----------------------------------------------
-- The text of `sql/9029` with one condition changed: the signer of an ST whose last day
-- is still to come.
ALTER POLICY awcms_ssk_staff_positions_scope_read ON awcms_ssk_staff_positions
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
            AND e.deleted_at IS NULL
            AND e.hired_on <= (now() AT TIME ZONE 'Asia/Jakarta')::date
            AND (e.terminated_on IS NULL
                 OR e.terminated_on > (now() AT TIME ZONE 'Asia/Jakarta')::date)
            AND d.decision = 'approve' AND ps.is_final
        )
      )
    )
  );
