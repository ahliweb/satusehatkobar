-- `ssk` official decisions: policies and guards (issue S1/16, ADR-SSK-0002). The
-- permissions are `sql/9017`; the tables are `sql/9001`.
--
-- What this file makes the DATABASE decide, for every role that can reach the tables:
--
--   1. A decision (REQ-016 to REQ-019, ALG-003): written only on the open step of
--      the round under review of an order that is `in_review` (`STALE_ROUND`), with
--      the content hash the decider saw (`STALE_ROUND`), by the person who holds the
--      office of the step today and not by the creator, the submitter, an executor or
--      someone who already decided in this round (`SELF_DECISION`, SOD-01 to SOD-03;
--      `NOT_OFFICE_HOLDER`), with a reason of ten characters or more to return or
--      reject (`REASON_REQUIRED`). The table is append-only since `sql/9002`.
--   2. An order leaves review only by such a decision, and is approved only when the
--      final step of its flow is approved with nothing left to run (REQ-016,
--      ALG-002 invariant 3). The official writes that one update through a branch of
--      the duty order policy that needs a decision of the same actor in the same
--      transaction.
--   3. The steps still waiting close with a return or a rejection, as with a
--      cancellation.
--   4. A document is written only for an approved order (TST-016-2), by a request
--      with an acting user.
--
-- The tags in the messages are read by the application (`classifyDraftError`), as in
-- `sql/9013` and `sql/9016`. A write made with no acting user (a migration, a seed,
-- the owner) is not bound by the transition and step checks, as before; the runtime
-- role can reach no row without one.

-- 1. A decision ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_decision_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_round_order uuid;
  v_round_no integer;
  v_round_hash text;
  v_round_creator uuid;
  v_order_creator uuid;
  v_order_status text;
  v_order_round integer;
  v_step_round uuid;
  v_step_role text;
  v_step_unit uuid;
  v_step_state text;
  v_holder_user uuid;
  v_holder_role text;
  v_holder_unit uuid;
  v_holder_ok boolean;
BEGIN
  SELECT r.duty_order_id, r.content_sha256, r.created_by, r.round_no::int
    INTO v_round_order, v_round_hash, v_round_creator, v_round_no
  FROM awcms_ssk_duty_order_rounds r
  WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.round_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: the round of a decision is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  SELECT o.created_by, o.status, o.current_round::int
    INTO v_order_creator, v_order_status, v_order_round
  FROM awcms_ssk_duty_orders o
  WHERE o.tenant_id = NEW.tenant_id AND o.id = v_round_order;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: the duty order of a decision is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  SELECT s.round_id, s.role_key, s.unit_id, s.state
    INTO v_step_round, v_step_role, v_step_unit, v_step_state
  FROM awcms_ssk_approval_steps s
  WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.step_id;

  IF NOT FOUND OR v_step_round IS DISTINCT FROM NEW.round_id THEN
    RAISE EXCEPTION 'awcms_ssk: the step of a decision is missing or belongs to another round'
      USING ERRCODE = '23503';
  END IF;

  -- Only the round under review of an order in review is decided; a round that a
  -- later submission replaced, or an order that was cancelled, is stale.
  IF v_order_status <> 'in_review' OR v_round_no IS DISTINCT FROM v_order_round THEN
    RAISE EXCEPTION 'awcms_ssk: [STALE_ROUND] only the round under review of an order in review is decided'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.content_sha256 IS DISTINCT FROM v_round_hash THEN
    RAISE EXCEPTION 'awcms_ssk: [STALE_ROUND] the content seen by the decider is not the content of the round'
      USING ERRCODE = '55000';
  END IF;

  -- Only the open step is decided; the step moves on after the insert.
  IF v_step_state IN ('approved', 'returned', 'rejected') THEN
    RAISE EXCEPTION 'awcms_ssk: [ALREADY_DECIDED] this step was already decided'
      USING ERRCODE = '55000';
  END IF;

  IF v_step_state <> 'open' THEN
    RAISE EXCEPTION 'awcms_ssk: [STALE_ROUND] only the open step of a round can be decided'
      USING ERRCODE = '55000';
  END IF;

  -- Authority: the office used is the decider's own, for this step's office and
  -- unit, not revoked, and in force now.
  SELECT h.tenant_user_id, h.role_key, h.unit_id,
         (h.revoked_at IS NULL
          AND h.effective_from <= now()
          AND (h.effective_to IS NULL OR h.effective_to > now()))
    INTO v_holder_user, v_holder_role, v_holder_unit, v_holder_ok
  FROM awcms_ssk_office_holders h
  WHERE h.tenant_id = NEW.tenant_id AND h.id = NEW.office_holder_id;

  IF NOT FOUND
     OR v_holder_user IS DISTINCT FROM NEW.decided_by
     OR v_holder_role IS DISTINCT FROM v_step_role
     OR v_holder_unit IS DISTINCT FROM v_step_unit
     OR NOT v_holder_ok THEN
    RAISE EXCEPTION 'awcms_ssk: [NOT_OFFICE_HOLDER] the decider does not hold the office of this step'
      USING ERRCODE = '42501';
  END IF;

  -- SOD-01: whoever drafted or submitted the duty order does not decide it.
  IF NEW.decided_by IN (v_order_creator, v_round_creator) THEN
    RAISE EXCEPTION 'awcms_ssk: [SELF_DECISION] SOD-01 the creator of a duty order cannot decide it'
      USING ERRCODE = '42501';
  END IF;

  -- SOD-02: an executor does not decide the duty order they are assigned to.
  IF EXISTS (
    SELECT 1
    FROM awcms_ssk_duty_order_members m
    JOIN awcms_hr_employments e
      ON e.tenant_id = m.tenant_id AND e.id = m.employment_id
    WHERE m.tenant_id = NEW.tenant_id
      AND m.duty_order_id = v_round_order
      AND e.tenant_user_id = NEW.decided_by
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [SELF_DECISION] SOD-02 an executor cannot decide the duty order they are assigned to'
      USING ERRCODE = '42501';
  END IF;

  -- SOD-03: one person decides at most one step of a round (the unique key of
  -- `sql/9001` is the backstop).
  IF EXISTS (
    SELECT 1 FROM awcms_ssk_approval_decisions dd
    WHERE dd.tenant_id = NEW.tenant_id AND dd.round_id = NEW.round_id
      AND dd.decided_by = NEW.decided_by
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [SELF_DECISION] SOD-03 one person decides at most one step of a round'
      USING ERRCODE = '42501';
  END IF;

  -- A return or a rejection says why (REQ-019).
  IF NEW.decision IN ('return', 'reject')
     AND (NEW.reason IS NULL
          OR char_length(btrim(NEW.reason)) < 10
          OR char_length(NEW.reason) > 1000) THEN
    RAISE EXCEPTION 'awcms_ssk: [REASON_REQUIRED] a return or a rejection needs a reason of 10 to 1000 characters'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- 2. An order leaves review only by a decision -------------------------------------------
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
  v_decision text;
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

  -- The edges of ALG-002. The approval edge is guarded below; the issue and revoke
  -- edges are taken by the document slices and are allowed here so the table does
  -- not need another migration.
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

  -- An order leaves review only by a decision (REQ-016, REQ-019, ALG-002): the
  -- decision of the actor, written in this very transaction, on a step of the round
  -- under review, and for an approval the final step of the flow with nothing left
  -- to run.
  IF OLD.status = 'in_review' AND NEW.status IN ('approved', 'returned', 'rejected')
     AND v_actor IS NOT NULL THEN
    v_decision := CASE NEW.status
      WHEN 'approved' THEN 'approve'
      WHEN 'returned' THEN 'return'
      ELSE 'reject'
    END;

    IF NOT EXISTS (
      SELECT 1
      FROM awcms_ssk_approval_decisions dd
      JOIN awcms_ssk_duty_order_rounds r
        ON r.tenant_id = dd.tenant_id AND r.id = dd.round_id
      JOIN awcms_ssk_approval_steps s
        ON s.tenant_id = dd.tenant_id AND s.id = dd.step_id
      WHERE dd.tenant_id = NEW.tenant_id
        AND r.duty_order_id = NEW.id AND r.round_no = NEW.current_round
        AND dd.decision = v_decision AND dd.decided_by = v_actor
        AND dd.created_at = now()
        AND s.state = CASE NEW.status
          WHEN 'approved' THEN 'approved'
          WHEN 'returned' THEN 'returned'
          ELSE 'rejected'
        END
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [INVALID_TRANSITION] a duty order leaves review only by a decision of the round under review'
        USING ERRCODE = '55000';
    END IF;

    IF NEW.status = 'approved' THEN
      IF NOT EXISTS (
        SELECT 1
        FROM awcms_ssk_approval_steps s
        JOIN awcms_ssk_duty_order_rounds r
          ON r.tenant_id = s.tenant_id AND r.id = s.round_id
        JOIN awcms_ssk_approval_policy_steps ps
          ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
         AND ps.step_no = s.step_no
        WHERE s.tenant_id = NEW.tenant_id AND s.duty_order_id = NEW.id
          AND r.round_no = NEW.current_round
          AND ps.is_final AND s.state = 'approved'
      ) OR EXISTS (
        SELECT 1
        FROM awcms_ssk_approval_steps s
        JOIN awcms_ssk_duty_order_rounds r
          ON r.tenant_id = s.tenant_id AND r.id = s.round_id
        WHERE s.tenant_id = NEW.tenant_id AND s.duty_order_id = NEW.id
          AND r.round_no = NEW.current_round
          AND s.state NOT IN ('approved', 'skipped')
      ) THEN
        RAISE EXCEPTION 'awcms_ssk: [INVALID_TRANSITION] the final step of the flow must be approved and no step may be left to run'
          USING ERRCODE = '55000';
      END IF;
    END IF;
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

-- 3. The steps still waiting or open close with the end of a round -------------------------
-- The function `awcms_ssk_close_steps_on_cancel` of `sql/9016` becomes this one,
-- fired for a return and a rejection as well.
DROP TRIGGER IF EXISTS awcms_ssk_duty_orders_close_steps ON awcms_ssk_duty_orders;
DROP FUNCTION IF EXISTS awcms_ssk_close_steps_on_cancel();

CREATE OR REPLACE FUNCTION awcms_ssk_close_steps_on_end()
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
  WHEN (OLD.status IS DISTINCT FROM NEW.status
        AND NEW.status IN ('cancelled', 'returned', 'rejected'))
  EXECUTE FUNCTION awcms_ssk_close_steps_on_end();

-- 4. The steps: a decision moves its step, the rest of the round closes with it -------------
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

  -- A cancellation, and the end of a round by a return or a rejection, close the
  -- steps that were still waiting or open.
  IF OLD.state IN ('open', 'waiting') AND NEW.state = 'closed'
     AND (v_order_status = 'cancelled'
          OR (v_order_status IN ('returned', 'rejected')
              AND v_round_no = v_current_round)) THEN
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

-- 5. A document is written only for an approved order (TST-016-2, REQ-016) ------------------
-- The document slices (S1/18 to S1/22) write documents; the database already refuses
-- one for an order the officials have not approved. The SOD-04 check of `sql/9002`
-- stays as it was.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_document_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
BEGIN
  IF awcms_ssk_ctx_actor() IS NOT NULL THEN
    SELECT o.status INTO v_status
    FROM awcms_ssk_duty_orders o
    WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.duty_order_id;

    IF NOT FOUND OR v_status NOT IN ('approved', 'issued', 'signed') THEN
      RAISE EXCEPTION 'awcms_ssk: [ORDER_NOT_APPROVED] a document is written only for an approved duty order'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  -- SOD-04: whoever decided on the duty order does not issue its document.
  IF EXISTS (
    SELECT 1
    FROM awcms_ssk_approval_decisions d
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = d.tenant_id AND r.id = d.round_id
    WHERE d.tenant_id = NEW.tenant_id
      AND r.duty_order_id = NEW.duty_order_id
      AND d.decided_by = NEW.created_by
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: SOD-04 a decider of a duty order cannot issue its document'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- 6. The duty order policy with the decision branch -----------------------------------------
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
      -- The one write an official makes to an order: the end of a review, on an order
      -- whose step the official holds (the probe set of the actor context). The
      -- policy does not read the decisions table (its own policy reads this one, and
      -- PostgreSQL refuses the recursion); the transition guard proves that the actor
      -- wrote a decision of the matching kind in this very transaction.
      OR (status IN ('approved', 'returned', 'rejected')
          AND id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_duty_orders'))))
    )
  );
