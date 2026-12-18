-- `ssk` submission and round formation: policies and guards (issue S1/15,
-- ADR-SSK-0002). The schema is `sql/9015`.
--
-- What this file makes the DATABASE decide, for every role that can reach the tables:
--
--   1. The flow of a round: only the version in force today for the level of the
--      order's unit (`awcms_ssk_effective_policy`, TST-014), pinned for the life of
--      the round.
--   2. The steps of a round (ALG-003, `awcms_ssk_approval_plan`): formed in the
--      same transaction as the round, from that flow, with the skipped steps and
--      their reasons, the holder planned for each, the first step opened. A step
--      row that is not exactly what the plan says is refused (TST-015, TST-040).
--   3. The state machine of ALG-002 now also covers the cancellation (who, why,
--      when) and demands the first open step before an order is `in_review`.
--   4. The parts of a round: `costs` open only to a request made with a cost
--      permission, `identities` only to one made with `ssk.documents.read`, and
--      only written in the transaction that wrote the round (REQ-034, REQ-035).
--
-- A write made with no acting user (a migration, a seed, the owner) is not bound by
-- the guards below, as in `sql/9013`; the runtime role can reach no row without one.

-- 1. The flow in force -----------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_effective_policy(
  p_tenant uuid,
  p_org_level text,
  p_day date
)
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT p.id
  FROM awcms_ssk_approval_policies p
  WHERE p.tenant_id = p_tenant
    AND p.org_level = p_org_level
    AND p.status = 'published'
    AND p.effective_from <= p_day
  ORDER BY p.effective_from DESC, p.version DESC
  LIMIT 1
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_effective_policy(uuid, text, date) TO awcms_app;

-- 2. ALG-003: the steps a duty order would get under a flow ------------------------------
-- One row per step of the flow, in order. `r_state` is `skipped`, `open` (the first
-- step that is not skipped) or `waiting`; `r_eligible` is false for a step that has
-- to run and has nobody who may decide it (the creator and the executors are left
-- out first, then Plt and Plh come before a definitive holder).
--
-- Reads as the caller: units, offices and holders are readable to any acting user,
-- the members of the order only within the scope that reaches the order.
CREATE OR REPLACE FUNCTION awcms_ssk_approval_plan(
  p_tenant uuid,
  p_order uuid,
  p_policy uuid
)
RETURNS TABLE (
  r_step_no smallint,
  r_role_key text,
  r_unit_id uuid,
  r_state text,
  r_skip_reason text,
  r_holder_id uuid,
  r_eligible boolean
)
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_creator uuid;
  v_unit uuid;
  v_has_cost boolean;
  v_unit_office uuid;
  v_institution_office uuid;
  v_top boolean;
  v_excluded uuid[];
  v_nos smallint[] := '{}';
  v_roles text[] := '{}';
  v_units uuid[] := '{}';
  v_skips text[] := '{}';
  v_holders uuid[] := '{}';
  v_users uuid[] := '{}';
  s record;
  v_step_unit uuid;
  v_skip text;
  v_holder uuid;
  v_user uuid;
  v_open_taken boolean := false;
  n integer;
  i integer;
  j integer;
BEGIN
  SELECT d.created_by, d.unit_id, d.has_cost, u.office_id, u.institution_office_id
  INTO v_creator, v_unit, v_has_cost, v_unit_office, v_institution_office
  FROM awcms_ssk_duty_orders d
  JOIN awcms_ssk_units u ON u.tenant_id = d.tenant_id AND u.id = d.unit_id
  WHERE d.tenant_id = p_tenant AND d.id = p_order;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [ORDER_NOT_VISIBLE] the duty order of a plan is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  v_top := v_unit_office = v_institution_office;

  SELECT coalesce(array_agg(DISTINCT e.tenant_user_id), '{}')
  INTO v_excluded
  FROM awcms_ssk_duty_order_members m
  JOIN awcms_hr_employments e
    ON e.tenant_id = m.tenant_id AND e.id = m.employment_id
  WHERE m.tenant_id = p_tenant AND m.duty_order_id = p_order
    AND e.tenant_user_id IS NOT NULL;

  v_excluded := array_append(v_excluded, v_creator);

  FOR s IN
    SELECT ps.step_no, ps.role_key, ps.unit_source, ps.condition
    FROM awcms_ssk_approval_policy_steps ps
    WHERE ps.tenant_id = p_tenant AND ps.policy_id = p_policy
    ORDER BY ps.step_no
  LOOP
    v_step_unit := CASE s.unit_source
      WHEN 'own_unit' THEN v_unit
      WHEN 'institution' THEN (
        SELECT u2.id FROM awcms_ssk_units u2
        WHERE u2.tenant_id = p_tenant AND u2.office_id = v_institution_office
      )
      ELSE (
        SELECT u2.id
        FROM awcms_offices o
        JOIN awcms_ssk_units u2
          ON u2.tenant_id = o.tenant_id AND u2.office_id = o.parent_office_id
        WHERE o.tenant_id = p_tenant AND o.id = v_unit_office
      )
    END;

    v_skip := CASE
      WHEN s.condition = 'has_cost' AND NOT v_has_cost THEN 'no_cost'
      WHEN s.condition = 'from_subunit' AND v_top THEN 'not_subunit'
      ELSE NULL
    END;

    v_holder := NULL;
    v_user := NULL;

    IF v_skip IS NULL AND v_step_unit IS NOT NULL THEN
      SELECT h.id, h.tenant_user_id
      INTO v_holder, v_user
      FROM awcms_ssk_office_holders h
      WHERE h.tenant_id = p_tenant
        AND h.unit_id = v_step_unit
        AND h.role_key = s.role_key
        AND h.revoked_at IS NULL
        AND h.effective_from <= now()
        AND (h.effective_to IS NULL OR h.effective_to > now())
        AND h.tenant_user_id <> ALL (v_excluded)
      ORDER BY (h.capacity = 'definitive'), h.effective_from, h.id
      LIMIT 1;
    END IF;

    v_nos := array_append(v_nos, s.step_no);
    v_roles := array_append(v_roles, s.role_key);
    v_units := array_append(v_units, coalesce(v_step_unit, v_unit));
    v_skips := array_append(v_skips, v_skip);
    v_holders := array_append(v_holders, v_holder);
    v_users := array_append(v_users, v_user);
  END LOOP;

  n := coalesce(array_length(v_nos, 1), 0);

  -- ALG-003 step 4: the step of the unit head is skipped when the same person is
  -- the holder of the next step that will run. Not the finance step.
  FOR i IN REVERSE n..1 LOOP
    IF v_skips[i] IS NULL AND v_roles[i] = 'unit_head' AND v_users[i] IS NOT NULL THEN
      j := i + 1;

      WHILE j <= n AND v_skips[j] IS NOT NULL LOOP
        j := j + 1;
      END LOOP;

      IF j <= n AND v_users[j] IS NOT NULL AND v_users[j] = v_users[i] THEN
        v_skips[i] := 'same_officer';
        v_holders[i] := NULL;
      END IF;
    END IF;
  END LOOP;

  FOR i IN 1..n LOOP
    r_step_no := v_nos[i];
    r_role_key := v_roles[i];
    r_unit_id := v_units[i];
    r_skip_reason := v_skips[i];
    r_holder_id := v_holders[i];

    IF v_skips[i] IS NOT NULL THEN
      r_state := 'skipped';
      r_eligible := true;
    ELSE
      r_eligible := v_holders[i] IS NOT NULL;

      IF NOT v_open_taken THEN
        r_state := 'open';
        v_open_taken := true;
      ELSE
        r_state := 'waiting';
      END IF;
    END IF;

    RETURN NEXT;
  END LOOP;

  RETURN;
END;
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_approval_plan(uuid, uuid, uuid) TO awcms_app;

-- 3. Duty order: the state machine of ALG-002, now with the cancellation and the first open step -----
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

  -- The reason of a cancellation, once written, never changes.
  IF OLD.cancel_reason IS NOT NULL
     AND (NEW.cancel_reason, NEW.cancelled_at, NEW.cancelled_by)
         IS DISTINCT FROM (OLD.cancel_reason, OLD.cancelled_at, OLD.cancelled_by) THEN
    RAISE EXCEPTION 'awcms_ssk: [CONTENT_FROZEN] the cancellation of a duty order never changes'
      USING ERRCODE = '55000';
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

  -- A cancellation is the creator's, takes a reason of ten characters or more and
  -- says who and when (REQ-012). An issued order is revoked, never cancelled: that
  -- case is refused by the transition table above.
  IF NEW.status = 'cancelled' AND v_actor IS NOT NULL THEN
    IF v_actor IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator cancels a duty order'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.cancel_reason IS NULL
       OR char_length(btrim(NEW.cancel_reason)) < 10
       OR NEW.cancelled_by IS DISTINCT FROM v_actor
       OR NEW.cancelled_at IS NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [REASON_REQUIRED] a cancellation needs a reason of at least ten characters'
        USING ERRCODE = '23514';
    END IF;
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

    -- The round carries its steps, formed with it (ALG-003): the first one is open.
    IF v_actor IS NOT NULL
       AND NOT EXISTS (
         SELECT 1
         FROM awcms_ssk_approval_steps s
         JOIN awcms_ssk_duty_order_rounds r
           ON r.tenant_id = s.tenant_id AND r.id = s.round_id
         WHERE s.tenant_id = NEW.tenant_id AND s.duty_order_id = NEW.id
           AND r.round_no = NEW.current_round AND s.state = 'open'
       ) THEN
      RAISE EXCEPTION 'awcms_ssk: [ROUND_MISMATCH] a submission opens the first step of its round'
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

-- 4. Rounds: written for a draft or returned order, by its creator, as the next number, from the policy in force ---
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
  v_org_level text;
  v_policy uuid;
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

  -- The flow of the round is the version in force for the level of the order's unit
  -- on today's date in Asia/Jakarta, and nothing else (ALG-003, TST-014).
  SELECT u.org_level INTO v_org_level
  FROM awcms_ssk_duty_orders d
  JOIN awcms_ssk_units u ON u.tenant_id = d.tenant_id AND u.id = d.unit_id
  WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.duty_order_id;

  v_policy := awcms_ssk_effective_policy(
    NEW.tenant_id, v_org_level, (now() AT TIME ZONE 'Asia/Jakarta')::date
  );

  IF v_policy IS NULL THEN
    RAISE EXCEPTION 'awcms_ssk: [POLICY_NOT_PUBLISHED] no approval flow is in force for this organisation level'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.policy_id IS DISTINCT FROM v_policy THEN
    RAISE EXCEPTION 'awcms_ssk: [POLICY_MISMATCH] a round pins the approval flow in force today'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
-- 5. Steps: formed with their round, never written by hand ----------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_form_round_steps()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_step smallint;
  v_role text;
BEGIN
  IF v_actor IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT pl.r_step_no, pl.r_role_key
  INTO v_step, v_role
  FROM awcms_ssk_approval_plan(NEW.tenant_id, NEW.duty_order_id, NEW.policy_id) pl
  WHERE NOT pl.r_eligible
  ORDER BY pl.r_step_no
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [NO_ELIGIBLE_APPROVER] no one can decide step %', v_step
      USING ERRCODE = '23514', DETAIL = v_step::text || ',' || v_role;
  END IF;

  INSERT INTO awcms_ssk_approval_steps (
    tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state,
    skip_reason, opened_at, planned_holder_id, created_by
  )
  SELECT NEW.tenant_id, NEW.id, NEW.duty_order_id, pl.r_step_no, pl.r_role_key,
         pl.r_unit_id, pl.r_state, pl.r_skip_reason,
         CASE WHEN pl.r_state = 'open' THEN now() END, pl.r_holder_id,
         NEW.created_by
  FROM awcms_ssk_approval_plan(NEW.tenant_id, NEW.duty_order_id, NEW.policy_id) pl;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [POLICY_NOT_PUBLISHED] the approval flow of a round has no steps'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_order_rounds_form_steps
  AFTER INSERT ON awcms_ssk_duty_order_rounds
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_form_round_steps();

-- A step row is exactly what the plan says, written in the transaction of its round.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_step_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_policy uuid;
BEGIN
  IF awcms_ssk_ctx_actor() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT r.policy_id INTO v_policy
  FROM awcms_ssk_duty_order_rounds r
  WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.round_id
    AND r.duty_order_id = NEW.duty_order_id
    AND r.created_at = now();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [STEP_NOT_PLANNED] a step is written with its round, in one transaction'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM awcms_ssk_approval_plan(NEW.tenant_id, NEW.duty_order_id, v_policy) pl
    WHERE pl.r_step_no = NEW.step_no
      AND pl.r_role_key = NEW.role_key
      AND pl.r_unit_id = NEW.unit_id
      AND pl.r_state = NEW.state
      AND pl.r_skip_reason IS NOT DISTINCT FROM NEW.skip_reason
      AND pl.r_holder_id IS NOT DISTINCT FROM NEW.planned_holder_id
      AND NEW.opened_at IS NOT DISTINCT FROM (CASE WHEN pl.r_state = 'open' THEN now() END)
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [STEP_NOT_PLANNED] a step must be the one the approval flow plans'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_approval_steps_insert_guard
  BEFORE INSERT ON awcms_ssk_approval_steps
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_step_insert();

-- The moves of a step (ALG-003 invariants): closed with a cancelled order; decided by
-- a decision written in the same request; opened when every step before it is
-- approved or skipped and no other step of the round is open. Nothing else changes a
-- step, so a statement that skips the application cannot approve one by hand. The
-- write of the decision itself, and what follows it, is S1/16.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_step_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_order_status text;
  v_current_round integer;
  v_round_no integer;
  v_decision text;
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id
     OR NEW.round_id <> OLD.round_id OR NEW.duty_order_id <> OLD.duty_order_id
     OR NEW.step_no <> OLD.step_no OR NEW.role_key <> OLD.role_key
     OR NEW.unit_id <> OLD.unit_id
     OR NEW.skip_reason IS DISTINCT FROM OLD.skip_reason
     OR NEW.planned_holder_id IS DISTINCT FROM OLD.planned_holder_id
     OR NEW.created_at <> OLD.created_at OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'awcms_ssk: [INVALID_TRANSITION] the identity of an approval step never changes'
      USING ERRCODE = '55000';
  END IF;

  -- The time a step was opened is set once, when it opens, and never changes.
  IF NEW.opened_at IS DISTINCT FROM OLD.opened_at
     AND NOT (OLD.opened_at IS NULL AND OLD.state = 'waiting' AND NEW.state = 'open') THEN
    RAISE EXCEPTION 'awcms_ssk: [INVALID_TRANSITION] the identity of an approval step never changes'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.state = OLD.state OR awcms_ssk_ctx_actor() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT d.status, d.current_round::int INTO v_order_status, v_current_round
  FROM awcms_ssk_duty_orders d
  WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.duty_order_id;

  SELECT r.round_no::int INTO v_round_no
  FROM awcms_ssk_duty_order_rounds r
  WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.round_id;

  -- A cancellation closes the steps that were still waiting or open.
  IF OLD.state IN ('open', 'waiting') AND NEW.state = 'closed'
     AND v_order_status = 'cancelled' THEN
    RETURN NEW;
  END IF;

  -- A decision moves the step it was made on, in the request that wrote it, and only
  -- the step of the round under review.
  IF OLD.state = 'open' AND NEW.state IN ('approved', 'returned', 'rejected')
     AND v_order_status = 'in_review' AND v_round_no = v_current_round THEN
    SELECT dd.decision INTO v_decision
    FROM awcms_ssk_approval_decisions dd
    WHERE dd.tenant_id = NEW.tenant_id AND dd.step_id = NEW.id
      AND dd.created_at = now();

    IF (v_decision = 'approve' AND NEW.state = 'approved')
       OR (v_decision = 'return' AND NEW.state = 'returned')
       OR (v_decision = 'reject' AND NEW.state = 'rejected') THEN
      RETURN NEW;
    END IF;
  END IF;

  -- The next step runs once every step before it is approved or skipped, and one
  -- step at a time is open.
  IF OLD.state = 'waiting' AND NEW.state = 'open'
     AND v_order_status = 'in_review' AND v_round_no = v_current_round
     AND NEW.opened_at IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM awcms_ssk_approval_steps o
       WHERE o.tenant_id = NEW.tenant_id AND o.round_id = NEW.round_id
         AND o.id <> NEW.id
         AND (o.state = 'open'
              OR (o.step_no < NEW.step_no AND o.state NOT IN ('approved', 'skipped')))
     ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'awcms_ssk: [INVALID_TRANSITION] an approval step cannot go from % to %', OLD.state, NEW.state
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_approval_steps_update_guard
  BEFORE UPDATE ON awcms_ssk_approval_steps
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_step_update();

-- The steps still waiting or open when an order is cancelled are closed with it.
CREATE OR REPLACE FUNCTION awcms_ssk_close_steps_on_cancel()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  UPDATE awcms_ssk_approval_steps s
  SET state = 'closed'
  WHERE s.tenant_id = NEW.tenant_id AND s.duty_order_id = NEW.id
    AND s.state IN ('open', 'waiting');

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_orders_close_steps
  AFTER UPDATE ON awcms_ssk_duty_orders
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'cancelled')
  EXECUTE FUNCTION awcms_ssk_close_steps_on_cancel();

-- 6. The parts of a round ------------------------------------------------------------------
CREATE POLICY awcms_ssk_duty_order_round_parts_tenant_isolation
  ON awcms_ssk_duty_order_round_parts
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

-- Read: the duty order is in reach AND the request carries the permission of the
-- kind. `costs` follows the cost lines (`ssk.cost_access`); `identities` holds the
-- full employee numbers and follows the print form (`ssk.document_access`, set only
-- for `ssk.documents.read`).
CREATE POLICY awcms_ssk_duty_order_round_parts_scope_read
  ON awcms_ssk_duty_order_round_parts
  AS RESTRICTIVE FOR SELECT
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (part_kind = 'costs' AND (SELECT awcms_ssk_ctx_flag('ssk.cost_access')))
      OR (part_kind = 'identities'
          AND (SELECT awcms_ssk_ctx_flag('ssk.document_access')))
    )
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_round_parts.tenant_id
        AND d.id = awcms_ssk_duty_order_round_parts.duty_order_id
    )
  );

-- Write: the creator of the round, in the request of the submission. A costs part
-- needs the cost permission as well.
CREATE POLICY awcms_ssk_duty_order_round_parts_scope_insert
  ON awcms_ssk_duty_order_round_parts
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND created_by = (SELECT awcms_ssk_ctx_actor())
    AND (
      part_kind = 'identities'
      OR (SELECT awcms_ssk_ctx_flag('ssk.cost_access'))
    )
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_order_rounds r
      WHERE r.tenant_id = awcms_ssk_duty_order_round_parts.tenant_id
        AND r.id = awcms_ssk_duty_order_round_parts.round_id
        AND r.created_by = (SELECT awcms_ssk_ctx_actor())
    )
  );

CREATE TRIGGER awcms_ssk_duty_order_round_parts_append_only
  BEFORE UPDATE OR DELETE ON awcms_ssk_duty_order_round_parts
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_mutation();

-- A part is written in the transaction that wrote its round, and no later.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_round_part_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF awcms_ssk_ctx_actor() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM awcms_ssk_duty_order_rounds r
    WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.round_id
      AND r.created_at = now()
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [ROUND_MISMATCH] a part of a round is written with the round, in one transaction'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_order_round_parts_insert_guard
  BEFORE INSERT ON awcms_ssk_duty_order_round_parts
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_round_part_insert();
