-- `ssk` duty order draft: row level policies, guards and the assignment conflict
-- probe (issue S1/12, ADR-SSK-0002).
--
-- The rules of ALG-002 (the statuses of a duty order), ALG-005 (assignment
-- conflicts) and REQ-005 to REQ-010, REQ-034, written here as the second copy of
-- what the API checks first (docs/ssk/access-control.md section 1, layer 4). Every
-- rule holds for every role that can reach the tables, not only for the code that
-- is calling today:
--
--   * A duty order is written as a draft (version 1, no round) in the name of its
--     creator, for an active unit, from a CONFIRMED agenda when it cites one.
--   * Its content (title, task, basis, dates, departure place, transport, the cost
--     flag) changes only while the order is a draft or was returned, only by its
--     creator, and every change moves the row version by exactly one. The agenda
--     link and the agenda snapshot never change (REQ-005).
--   * The status moves only along the edges of ALG-002. draft or returned ->
--     in_review is a SUBMISSION: it needs a new round that was written first, at
--     least one executor and one destination, the task and the basis, the departure
--     place and the transport when the order has a cost (REQ-051), and, for an
--     order with a cost, no other submitted order with a cost that overlaps one of
--     its executors on any day (MEMBER_CONFLICT; ALG-005, REQ-010). The executors
--     are locked in id order first, so two submissions made together do not both
--     pass.
--   * Executors, destinations and cost lines are written only while their duty
--     order is a draft or returned, only by its creator. A destination lies inside
--     the date range of the order, also when the range changes later.
--   * The cost lines are visible only to a request that opened its context with a
--     cost permission (`ssk.cost_access`, set by the API from `ssk.duty_costs.read`,
--     `ssk.duty_costs.update` or `ssk.duty_submissions.create`): the letter office
--     reads the order and never its amounts (REQ-034).
--   * A round is written only for a draft or returned order, by its creator, as the
--     next round number.
--
-- A write with no actor context is not an application write: row level security
-- already refuses every role it binds (the scope policy needs an actor), so only a
-- superuser or a migration reaches the guards that way. Those writes skip the rules
-- that name the actor (creator, frozen content, row version, the shape of an
-- application insert) and still meet every rule about the data (the edges of the
-- status machine, the identity of the agenda link, destinations inside the range,
-- the completeness of a submission, the conflict rule).
--
-- Guard failures carry a stable tag in the message, in square brackets, that the
-- API maps to the contract's error code.

-- 1. Content bounds the first schema left out -------------------------------------------
-- The contract bounds: title 3 to 200 (the lower bound is enforced at submission,
-- since earlier rows hold short placeholder titles), task up to 4000, basis up to
-- 1000, departure place up to 160, transport up to 80.
ALTER TABLE awcms_ssk_duty_orders
  ADD CONSTRAINT awcms_ssk_duty_orders_content_check
  CHECK (
    char_length(title) <= 200
    AND char_length(task_text) <= 4000
    AND (basis_text IS NULL OR char_length(basis_text) <= 1000)
    AND (depart_from IS NULL OR char_length(depart_from) <= 160)
    AND (transport_mode IS NULL OR char_length(transport_mode) <= 80)
  );

-- 2. The assignment conflict probe ----------------------------------------------------------
-- The duty order scope policy shows an actor only the orders in the actor's own
-- scope, but a conflict is a conflict whoever wrote the other letter. The function
-- opens the policy for ONE read, by setting `ssk.conflict_probe`, and restores the
-- previous value right after. It returns the facts a refusal must name (the
-- tracking code, the dates, whether the other order carries a cost), never a row.
-- Only an order that was submitted (a round exists) and is not rejected, cancelled
-- or revoked takes part (ALG-005: a draft blocks nobody).
CREATE OR REPLACE FUNCTION awcms_ssk_conflicting_assignments(
  p_tenant uuid,
  p_employments uuid[],
  p_from date,
  p_to date,
  p_ignore uuid
)
RETURNS TABLE (
  r_employment_id uuid,
  r_duty_order_id uuid,
  r_tracking_code text,
  r_starts_on date,
  r_ends_on date,
  r_has_cost boolean
)
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_previous text := coalesce(current_setting('ssk.conflict_probe', true), '');
BEGIN
  PERFORM set_config('ssk.conflict_probe', 'on', true);

  RETURN QUERY
    SELECT m.employment_id, d.id, d.tracking_code, d.starts_on, d.ends_on, d.has_cost
    FROM awcms_ssk_duty_order_members m
    JOIN awcms_ssk_duty_orders d
      ON d.tenant_id = m.tenant_id AND d.id = m.duty_order_id
    WHERE m.tenant_id = p_tenant
      AND m.employment_id = ANY (p_employments)
      AND (p_ignore IS NULL OR d.id <> p_ignore)
      AND d.current_round >= 1
      AND d.status NOT IN ('rejected', 'cancelled', 'revoked')
      -- Closed ranges: a day that touches counts.
      AND d.starts_on <= p_to
      AND p_from <= d.ends_on
    ORDER BY m.employment_id, d.starts_on, d.tracking_code;

  PERFORM set_config('ssk.conflict_probe', v_previous, true);

  RETURN;
END;
$$;

-- Takes the transaction-level advisory lock of every executor of an order, in id
-- order, so that two submissions made together check one after the other.
CREATE OR REPLACE FUNCTION awcms_ssk_lock_assignees(p_order uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_employment uuid;
BEGIN
  FOR v_employment IN
    SELECT DISTINCT m.employment_id
    FROM awcms_ssk_duty_order_members m
    WHERE m.duty_order_id = p_order
    ORDER BY m.employment_id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(v_employment::text, 9013));
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_conflicting_assignments(uuid, uuid[], date, date, uuid)
  TO awcms_app;
GRANT EXECUTE ON FUNCTION awcms_ssk_lock_assignees(uuid) TO awcms_app;

-- 3. Policies --------------------------------------------------------------------------------
-- 3.1 The duty order scope policy of `sql/9010` with one more way to READ a row:
-- while the probe function above runs. The write check is untouched, so the setting
-- never opens a write.
DROP POLICY IF EXISTS awcms_ssk_duty_orders_scope ON awcms_ssk_duty_orders;

CREATE POLICY awcms_ssk_duty_orders_scope ON awcms_ssk_duty_orders
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_duty_orders')))
      OR ((SELECT awcms_ssk_ctx_flag('ssk.scope_own'))
          AND created_by = (SELECT awcms_ssk_ctx_actor()))
      OR (agenda_id IS NOT NULL
          AND agenda_id::text = (SELECT nullif(current_setting('ssk.agenda_probe', true), '')))
      OR ((SELECT awcms_ssk_ctx_flag('ssk.conflict_probe'))
          AND current_round >= 1
          AND status NOT IN ('rejected', 'cancelled', 'revoked'))
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR ((SELECT awcms_ssk_ctx_flag('ssk.scope_own'))
          AND created_by = (SELECT awcms_ssk_ctx_actor()))
    )
  );

-- 3.2 Staff positions: a person's rank and position are read inside the units of the
-- caller's scope, for a person who is an executor of an order the caller can see,
-- and for the caller's own employment. Nothing writes the table through the API in
-- this slice, so the write check refuses every row.
CREATE POLICY awcms_ssk_staff_positions_tenant_isolation ON awcms_ssk_staff_positions
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_staff_positions_scope ON awcms_ssk_staff_positions
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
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
    )
  )
  WITH CHECK (false);

-- 3.3 Destinations follow the duty order they belong to.
CREATE POLICY awcms_ssk_duty_order_destinations_tenant_isolation
  ON awcms_ssk_duty_order_destinations
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_duty_order_destinations_scope
  ON awcms_ssk_duty_order_destinations
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_destinations.tenant_id
        AND d.id = awcms_ssk_duty_order_destinations.duty_order_id
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_destinations.tenant_id
        AND d.id = awcms_ssk_duty_order_destinations.duty_order_id
    )
  );

-- 3.4 Cost lines follow the duty order AND need the cost flag (REQ-034).
CREATE POLICY awcms_ssk_duty_order_cost_lines_tenant_isolation
  ON awcms_ssk_duty_order_cost_lines
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_duty_order_cost_lines_scope
  ON awcms_ssk_duty_order_cost_lines
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (SELECT awcms_ssk_ctx_flag('ssk.cost_access'))
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_cost_lines.tenant_id
        AND d.id = awcms_ssk_duty_order_cost_lines.duty_order_id
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (SELECT awcms_ssk_ctx_flag('ssk.cost_access'))
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_cost_lines.tenant_id
        AND d.id = awcms_ssk_duty_order_cost_lines.duty_order_id
    )
  );

-- 4. Duty order: insert guard ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_duty_order_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_unit_status text;
  v_agenda_status text;
BEGIN
  SELECT u.status INTO v_unit_status
  FROM awcms_ssk_units u
  WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.unit_id;

  -- An unknown unit is left to the foreign key and the tenant policy.
  IF v_unit_status = 'inactive' THEN
    RAISE EXCEPTION 'awcms_ssk: [UNIT_INACTIVE] a duty order takes an active unit'
      USING ERRCODE = '23514';
  END IF;

  IF v_actor IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.created_by IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] a duty order is written in the name of its creator only'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status <> 'draft' OR NEW.row_version <> 1 OR NEW.current_round <> 0 THEN
    RAISE EXCEPTION 'awcms_ssk: [ORDER_NOT_DRAFT] a duty order is written as a draft, version 1, with no round'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.agenda_id IS NOT NULL THEN
    SELECT a.status INTO v_agenda_status
    FROM awcms_ssk_agendas a
    WHERE a.tenant_id = NEW.tenant_id AND a.id = NEW.agenda_id;

    IF v_agenda_status IS DISTINCT FROM 'confirmed' THEN
      RAISE EXCEPTION 'awcms_ssk: [AGENDA_NOT_CONFIRMED] a duty order is made from a confirmed agenda only'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_orders_insert_guard
  BEFORE INSERT ON awcms_ssk_duty_orders
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_duty_order_insert();

-- 5. Duty order: update guard, the state machine of ALG-002 ---------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_duty_order_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_content_changed boolean;
  v_members integer;
  v_destinations integer;
  v_employments uuid[];
  v_codes text[];
BEGIN
  -- The agenda a duty order was made from, and what it said then, never change.
  IF NEW.agenda_id IS DISTINCT FROM OLD.agenda_id
     OR NEW.agenda_snapshot IS DISTINCT FROM OLD.agenda_snapshot THEN
    RAISE EXCEPTION 'awcms_ssk: [AGENDA_IMMUTABLE] the agenda link of a duty order never changes'
      USING ERRCODE = '55000';
  END IF;

  v_content_changed :=
    (NEW.title, NEW.task_text, NEW.basis_text, NEW.starts_on, NEW.ends_on,
     NEW.depart_from, NEW.transport_mode, NEW.has_cost)
    IS DISTINCT FROM
    (OLD.title, OLD.task_text, OLD.basis_text, OLD.starts_on, OLD.ends_on,
     OLD.depart_from, OLD.transport_mode, OLD.has_cost);

  IF v_actor IS NOT NULL
     AND (v_content_changed OR NEW.status IS DISTINCT FROM OLD.status)
     AND NEW.row_version IS DISTINCT FROM OLD.row_version + 1 THEN
    RAISE EXCEPTION 'awcms_ssk: [ROW_VERSION] every change moves the row version by exactly one'
      USING ERRCODE = '55000';
  END IF;

  IF v_content_changed THEN
    IF OLD.status NOT IN ('draft', 'returned') OR NEW.status <> OLD.status THEN
      RAISE EXCEPTION 'awcms_ssk: [CONTENT_FROZEN] only a draft or returned duty order changes its content'
        USING ERRCODE = '55000';
    END IF;

    IF v_actor IS NOT NULL AND v_actor IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator changes a duty order'
        USING ERRCODE = '42501';
    END IF;

    IF (NEW.starts_on IS DISTINCT FROM OLD.starts_on
        OR NEW.ends_on IS DISTINCT FROM OLD.ends_on)
       AND EXISTS (
         SELECT 1 FROM awcms_ssk_duty_order_destinations x
         WHERE x.tenant_id = NEW.tenant_id AND x.duty_order_id = NEW.id
           AND (x.arrive_on < NEW.starts_on OR x.leave_on > NEW.ends_on)
       ) THEN
      RAISE EXCEPTION 'awcms_ssk: [DESTINATION_OUT_OF_RANGE] a destination lies outside the dates of the duty order'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  -- The edges of ALG-002. The approval, issue and revoke edges are taken by later
  -- slices; they are allowed here so the table does not need another migration.
  IF NOT (
    (OLD.status = 'draft' AND NEW.status IN ('in_review', 'cancelled'))
    OR (OLD.status = 'in_review'
        AND NEW.status IN ('returned', 'approved', 'rejected', 'cancelled'))
    OR (OLD.status = 'returned' AND NEW.status IN ('in_review', 'cancelled'))
    OR (OLD.status = 'approved' AND NEW.status IN ('cancelled', 'issued'))
    OR (OLD.status = 'issued' AND NEW.status IN ('signed', 'revoked'))
    OR (OLD.status = 'signed' AND NEW.status = 'revoked')
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [INVALID_TRANSITION] a duty order cannot go from % to %', OLD.status, NEW.status
      USING ERRCODE = '55000';
  END IF;

  IF NEW.status = 'in_review' THEN
    -- A submission or a resubmission.
    IF v_actor IS NOT NULL AND v_actor IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator submits a duty order'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.current_round IS DISTINCT FROM OLD.current_round + 1
       OR NOT EXISTS (
         SELECT 1 FROM awcms_ssk_duty_order_rounds r
         WHERE r.tenant_id = NEW.tenant_id AND r.duty_order_id = NEW.id
           AND r.round_no = NEW.current_round
       ) THEN
      RAISE EXCEPTION 'awcms_ssk: [ROUND_MISMATCH] a submission writes the next round first'
        USING ERRCODE = '55000';
    END IF;

    IF char_length(btrim(NEW.title)) < 3
       OR char_length(btrim(NEW.task_text)) < 3
       OR (NEW.basis_text IS NULL AND NEW.agenda_id IS NULL) THEN
      RAISE EXCEPTION 'awcms_ssk: [INCOMPLETE] a submission needs a title, a task and a basis or an agenda'
        USING ERRCODE = '23514';
    END IF;

    SELECT count(*) INTO v_members
    FROM awcms_ssk_duty_order_members m
    WHERE m.tenant_id = NEW.tenant_id AND m.duty_order_id = NEW.id;

    SELECT count(*) INTO v_destinations
    FROM awcms_ssk_duty_order_destinations x
    WHERE x.tenant_id = NEW.tenant_id AND x.duty_order_id = NEW.id;

    IF v_members < 1 OR v_destinations < 1 THEN
      RAISE EXCEPTION 'awcms_ssk: [INCOMPLETE] a submission needs an executor and a destination'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.has_cost
       AND (btrim(coalesce(NEW.depart_from, '')) = ''
            OR btrim(coalesce(NEW.transport_mode, '')) = '') THEN
      RAISE EXCEPTION 'awcms_ssk: [INCOMPLETE] an order with a cost needs a departure place and a means of transport'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.has_cost THEN
      PERFORM awcms_ssk_lock_assignees(NEW.id);

      SELECT array_agg(DISTINCT m.employment_id) INTO v_employments
      FROM awcms_ssk_duty_order_members m
      WHERE m.tenant_id = NEW.tenant_id AND m.duty_order_id = NEW.id;

      SELECT array_agg(DISTINCT c.r_tracking_code ORDER BY c.r_tracking_code) INTO v_codes
      FROM awcms_ssk_conflicting_assignments(
        NEW.tenant_id, v_employments, NEW.starts_on, NEW.ends_on, NEW.id
      ) c
      WHERE c.r_has_cost;

      IF v_codes IS NOT NULL THEN
        RAISE EXCEPTION 'awcms_ssk: [MEMBER_CONFLICT] an executor is on another duty order with a cost on the same days'
          USING ERRCODE = '23505', DETAIL = array_to_string(v_codes, ',');
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_orders_transition_guard
  BEFORE UPDATE ON awcms_ssk_duty_orders
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_duty_order_transition();

-- 6. Executors, destinations and cost lines: written only on a draft, by its creator -------------
-- One function for the three tables. It reads the parent as the caller, under row
-- level security; a parent the caller cannot see is left to the policy and the
-- foreign key (the write is refused there).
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
      SELECT (e.deleted_at IS NULL AND e.terminated_on IS NULL)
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

CREATE TRIGGER awcms_ssk_duty_order_members_child_guard
  BEFORE INSERT OR UPDATE OR DELETE ON awcms_ssk_duty_order_members
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_duty_order_child();
CREATE TRIGGER awcms_ssk_duty_order_destinations_child_guard
  BEFORE INSERT OR DELETE ON awcms_ssk_duty_order_destinations
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_duty_order_child();
CREATE TRIGGER awcms_ssk_duty_order_cost_lines_child_guard
  BEFORE INSERT OR DELETE ON awcms_ssk_duty_order_cost_lines
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_duty_order_child();

-- Destinations and cost lines are replaced as sets, never changed in place: UPDATE
-- is refused for every role (the privilege is not granted either).
CREATE OR REPLACE FUNCTION awcms_ssk_reject_row_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'awcms_ssk: % is replaced as a set; UPDATE is not allowed', TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_duty_order_destinations_no_update
  BEFORE UPDATE ON awcms_ssk_duty_order_destinations
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_row_update();
CREATE TRIGGER awcms_ssk_duty_order_cost_lines_no_update
  BEFORE UPDATE ON awcms_ssk_duty_order_cost_lines
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_row_update();

-- 7. Rounds: written for a draft or returned order, by its creator, as the next number ------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_round_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_status text;
  v_creator uuid;
  v_round smallint;
BEGIN
  SELECT d.status, d.created_by, d.current_round
  INTO v_status, v_creator, v_round
  FROM awcms_ssk_duty_orders d
  WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.duty_order_id;

  IF NOT FOUND OR v_actor IS NULL THEN
    RETURN NEW;
  END IF;

  IF v_status NOT IN ('draft', 'returned') THEN
    RAISE EXCEPTION 'awcms_ssk: [ROUND_MISMATCH] a round is written for a draft or returned duty order only'
      USING ERRCODE = '55000';
  END IF;

  IF v_actor IS DISTINCT FROM v_creator THEN
    RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator submits a duty order'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.round_no IS DISTINCT FROM v_round + 1 THEN
    RAISE EXCEPTION 'awcms_ssk: [ROUND_MISMATCH] a round takes the next number'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_order_rounds_insert_guard
  BEFORE INSERT ON awcms_ssk_duty_order_rounds
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_round_insert();
