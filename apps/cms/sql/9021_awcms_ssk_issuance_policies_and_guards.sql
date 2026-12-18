-- `ssk` issuance: policies and guards (issue S1/19, ADR-SSK-0002). The tables are
-- `sql/9020` and `sql/9001`; the permissions are `sql/9019`.
--
-- What this file makes the DATABASE decide, for every role that can reach the tables:
--
--   1. Numbering (REQ-023, REQ-024, ALG-004). A counter moves up by exactly one, a
--      number is exactly the counter's value and the one after the highest number
--      of its series, so no number is skipped and none is taken twice; a counter that
--      moved without a number behind it is refused at commit. A number is never
--      deleted and never changed; an `issued` number only becomes `void`, and only
--      for a revoked document, with the revocation reason.
--   2. A document (REQ-025, REQ-050): written only for the current round of an
--      approved order, with a number of its own unit and type, a published template
--      of its own type, and, for a travel order, an order that has a cost, an
--      executor of that order and a registered signer (`NO_SPD_ISSUER`, before any
--      number is spent is the application's order; this is the second copy).
--   3. A revocation (REQ-028): the status goes one way (`issued` or `signed` to
--      `revoked`), carries a reason of ten characters or more, the person who did it,
--      and that person holds the final office of the order's flow today. A revoked
--      document never changes again, its number becomes void with the same reason,
--      revoking the ST revokes its travel orders and the duty order in the same
--      transaction (ALG-002).
--   4. An order moves to `issued` only with its ST and, for an order with a cost, a
--      travel order for every executor; it moves to `revoked` only with its ST
--      revoked by the actor.
--
-- The tags in the messages are read by the application (`classifyIssuanceError`), as
-- in `sql/9013`, `sql/9016` and `sql/9018`. A write made with no acting user (a
-- migration, a seed, the owner) is not bound by the transition and office checks, as
-- before; the runtime role can reach no row without one.

-- 1. Policies ------------------------------------------------------------------------------
CREATE POLICY awcms_ssk_number_sequences_tenant_isolation
  ON awcms_ssk_number_sequences
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

-- A series belongs to a unit; the letter office of the unit's institution reads and
-- advances it, and nobody else does.
CREATE POLICY awcms_ssk_number_sequences_scope
  ON awcms_ssk_number_sequences
  AS RESTRICTIVE FOR ALL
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

CREATE POLICY awcms_ssk_document_numbers_tenant_isolation
  ON awcms_ssk_document_numbers
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

-- Read: the unit's own scope, or any number whose document the actor can see (the
-- documents policy applies inside the subquery).
CREATE POLICY awcms_ssk_document_numbers_scope_read
  ON awcms_ssk_document_numbers
  AS RESTRICTIVE FOR SELECT
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR EXISTS (
        SELECT 1 FROM awcms_ssk_documents d
        WHERE d.tenant_id = awcms_ssk_document_numbers.tenant_id
          AND d.number_id = awcms_ssk_document_numbers.id
      )
    )
  );

-- A number is taken by the letter office of its unit.
CREATE POLICY awcms_ssk_document_numbers_scope_insert
  ON awcms_ssk_document_numbers
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
    )
  );

-- A number turns void with its document: by the letter office, or by the official who
-- revokes the document (who reaches the order through a step, not through a unit).
-- The guard below proves the document is revoked.
CREATE POLICY awcms_ssk_document_numbers_scope_update
  ON awcms_ssk_document_numbers
  AS RESTRICTIVE FOR UPDATE
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR EXISTS (
        SELECT 1 FROM awcms_ssk_documents d
        WHERE d.tenant_id = awcms_ssk_document_numbers.tenant_id
          AND d.number_id = awcms_ssk_document_numbers.id
      )
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR (status = 'void' AND EXISTS (
        SELECT 1 FROM awcms_ssk_documents d
        WHERE d.tenant_id = awcms_ssk_document_numbers.tenant_id
          AND d.number_id = awcms_ssk_document_numbers.id
          AND d.status = 'revoked'
      ))
    )
  );

-- The duty order policy of `sql/9018` with one more write for an official: the end of
-- a life, `revoked`, on an order whose step the official holds. The transition guard
-- and the order guard below prove the revocation was the actor's own.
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
      OR (status IN ('approved', 'returned', 'rejected', 'revoked')
          AND id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_duty_orders'))))
    )
  );

-- 2. The counter of a series --------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_number_sequence_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A series is made by the first number it gives.
    IF NEW.last_value <> 1 THEN
      RAISE EXCEPTION 'awcms_ssk: [NUMBER_GAP] a new series starts at one'
        USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
  END IF;

  IF (NEW.id, NEW.tenant_id, NEW.unit_id, NEW.document_type, NEW.year,
      NEW.pattern, NEW.created_by)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.unit_id, OLD.document_type, OLD.year,
      OLD.pattern, OLD.created_by) THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] a number series changes only its counter'
      USING ERRCODE = '55000';
  END IF;

  -- The counter only goes up, one number at a time.
  IF NEW.last_value <> OLD.last_value AND NEW.last_value <> OLD.last_value + 1 THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_GAP] the counter of a series moves up by exactly one'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_number_sequences_write_guard
  BEFORE INSERT OR UPDATE ON awcms_ssk_number_sequences
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_number_sequence_write();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_number_sequence_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] a number series is never deleted'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_number_sequences_delete_guard
  BEFORE DELETE ON awcms_ssk_number_sequences
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_number_sequence_delete();

-- At commit the counter equals the highest number written for the series: a counter
-- that moved without a number behind it (a skipped number) is refused.
CREATE OR REPLACE FUNCTION awcms_ssk_check_number_sequence_closed()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.last_value IS DISTINCT FROM (
    SELECT coalesce(max(n.value), 0)
    FROM awcms_ssk_document_numbers n
    WHERE n.tenant_id = NEW.tenant_id AND n.sequence_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_GAP] the counter of a series is not the highest number written'
      USING ERRCODE = '23514';
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER awcms_ssk_number_sequences_closed_check
  AFTER INSERT OR UPDATE ON awcms_ssk_number_sequences
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_check_number_sequence_closed();

-- 3. A number -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_number_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_last integer;
BEGIN
  SELECT s.last_value INTO v_last
  FROM awcms_ssk_number_sequences s
  WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.sequence_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_GAP] the series of a number is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  -- Exactly the counter, and exactly the one after the highest number of the series.
  IF NEW.value <> v_last
     OR NEW.value <> coalesce((
       SELECT max(n.value) FROM awcms_ssk_document_numbers n
       WHERE n.tenant_id = NEW.tenant_id AND n.sequence_id = NEW.sequence_id
     ), 0) + 1 THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_GAP] a number is the counter of its series and the next one in order'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.status <> 'issued' THEN
    RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a number is written as issued'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_document_numbers_insert_guard
  BEFORE INSERT ON awcms_ssk_document_numbers
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_number_insert();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_number_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF (NEW.id, NEW.tenant_id, NEW.sequence_id, NEW.unit_id, NEW.value,
      NEW.formatted, NEW.created_at, NEW.created_by)
     IS DISTINCT FROM
     (OLD.id, OLD.tenant_id, OLD.sequence_id, OLD.unit_id, OLD.value,
      OLD.formatted, OLD.created_at, OLD.created_by) THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] a number never changes, it only becomes void'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.status = OLD.status THEN
    IF (NEW.void_reason, NEW.voided_at)
       IS DISTINCT FROM (OLD.void_reason, OLD.voided_at) THEN
      RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] the reason a number is void never changes'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  -- The only move is issued to void, for the number of a revoked document.
  IF OLD.status <> 'issued' OR NEW.status <> 'void' THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] a void number is never used again'
      USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM awcms_ssk_documents d
    WHERE d.tenant_id = NEW.tenant_id AND d.number_id = NEW.id
      AND d.status = 'revoked' AND d.revoke_reason = NEW.void_reason
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] a number is void only with its revoked document and its reason'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_document_numbers_update_guard
  BEFORE UPDATE ON awcms_ssk_document_numbers
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_number_update();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_number_delete()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] a number is never deleted'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_document_numbers_delete_guard
  BEFORE DELETE ON awcms_ssk_document_numbers
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_number_delete();

-- 4. A document: issue ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_document_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
  v_unit uuid;
  v_institution_office uuid;
  v_has_cost boolean;
  v_current_round integer;
  v_round_no integer;
  v_number_status text;
  v_number_type text;
  v_number_unit uuid;
BEGIN
  IF awcms_ssk_ctx_actor() IS NOT NULL THEN
    SELECT o.status, o.unit_id, o.has_cost, o.current_round::int,
           u.institution_office_id
      INTO v_status, v_unit, v_has_cost, v_current_round, v_institution_office
    FROM awcms_ssk_duty_orders o
    JOIN awcms_ssk_units u ON u.tenant_id = o.tenant_id AND u.id = o.unit_id
    WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.duty_order_id;

    IF NOT FOUND OR v_status NOT IN ('approved', 'issued', 'signed') THEN
      RAISE EXCEPTION 'awcms_ssk: [ORDER_NOT_APPROVED] a document is written only for an approved duty order'
        USING ERRCODE = '23514';
    END IF;

    SELECT r.round_no::int INTO v_round_no
    FROM awcms_ssk_duty_order_rounds r
    WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.round_id;

    IF v_round_no IS DISTINCT FROM v_current_round THEN
      RAISE EXCEPTION 'awcms_ssk: [ROUND_MISMATCH] a document is written for the round that was approved'
        USING ERRCODE = '55000';
    END IF;

    IF NEW.status <> 'issued' THEN
      RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a document is written as issued'
        USING ERRCODE = '55000';
    END IF;

    SELECT n.status, s.document_type, s.unit_id
      INTO v_number_status, v_number_type, v_number_unit
    FROM awcms_ssk_document_numbers n
    JOIN awcms_ssk_number_sequences s
      ON s.tenant_id = n.tenant_id AND s.id = n.sequence_id
    WHERE n.tenant_id = NEW.tenant_id AND n.id = NEW.number_id;

    IF NOT FOUND
       OR v_number_status <> 'issued'
       OR v_number_type <> NEW.document_type
       OR v_number_unit <> v_unit THEN
      RAISE EXCEPTION 'awcms_ssk: [NUMBER_MISMATCH] a document carries an issued number of its own unit and type'
        USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM awcms_ssk_document_templates t
      WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.template_id
        AND t.document_type = NEW.document_type AND t.status = 'published'
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [TEMPLATE_NOT_PUBLISHED] a document uses a published template of its own type'
        USING ERRCODE = '23514';
    END IF;

    IF NEW.document_type = 'spd' THEN
      IF NOT v_has_cost THEN
        RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a travel order is written only for a duty order with a cost'
          USING ERRCODE = '23514';
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM awcms_ssk_duty_order_members m
        WHERE m.tenant_id = NEW.tenant_id AND m.id = NEW.member_id
          AND m.duty_order_id = NEW.duty_order_id
      ) THEN
        RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a travel order is for an executor of the duty order'
          USING ERRCODE = '23514';
      END IF;

      -- REQ-050: the signer of the travel order is registered for the institution.
      IF NOT EXISTS (
        SELECT 1
        FROM awcms_ssk_office_holders h
        JOIN awcms_ssk_units iu
          ON iu.tenant_id = h.tenant_id AND iu.id = h.unit_id
        WHERE h.tenant_id = NEW.tenant_id
          AND iu.office_id = v_institution_office
          AND h.role_key = 'commitment_officer'
          AND h.revoked_at IS NULL AND h.effective_from <= now()
          AND (h.effective_to IS NULL OR h.effective_to > now())
      ) THEN
        RAISE EXCEPTION 'awcms_ssk: [NO_SPD_ISSUER] no travel order signer is registered for the institution'
          USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.member_id IS NOT NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a duty order letter names no executor'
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
    RAISE EXCEPTION 'awcms_ssk: [SELF_DECISION] SOD-04 a decider of a duty order cannot issue its document'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

-- 5. A document: revoke --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_document_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_final_unit uuid;
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id
     OR NEW.duty_order_id <> OLD.duty_order_id
     OR NEW.round_id <> OLD.round_id
     OR NEW.document_type <> OLD.document_type
     OR NEW.member_id IS DISTINCT FROM OLD.member_id
     OR NEW.number_id <> OLD.number_id
     OR NEW.template_id <> OLD.template_id
     OR NEW.content_snapshot <> OLD.content_snapshot
     OR NEW.content_sha256 <> OLD.content_sha256
     OR NEW.dated_on <> OLD.dated_on
     OR NEW.issuance_mode <> OLD.issuance_mode
     OR NEW.verification_code IS DISTINCT FROM OLD.verification_code
     OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'awcms_ssk: the content of an issued document cannot change'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.status = OLD.status THEN
    IF (NEW.revoke_reason, NEW.revoked_by, NEW.revoked_at)
       IS DISTINCT FROM (OLD.revoke_reason, OLD.revoked_by, OLD.revoked_at) THEN
      RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] the revocation of a document never changes'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a revoked document never changes again'
      USING ERRCODE = '55000';
  END IF;

  -- `issued` to `signed` waits for a clean signed file (S1/21); until then no edge
  -- leads there.
  IF NEW.status <> 'revoked' THEN
    RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a document is revoked or stays as it is'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.revoke_reason IS NULL
     OR char_length(btrim(NEW.revoke_reason)) < 10 THEN
    RAISE EXCEPTION 'awcms_ssk: [REASON_REQUIRED] a revocation needs a reason of at least ten characters'
      USING ERRCODE = '23514';
  END IF;

  IF v_actor IS NOT NULL THEN
    IF NEW.revoked_by IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_OFFICE_HOLDER] a document is revoked by the person who signs the revocation'
        USING ERRCODE = '42501';
    END IF;

    -- REQ-028: the final office of the flow of this order, held today.
    SELECT s.unit_id INTO v_final_unit
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_order_rounds r
      ON r.tenant_id = s.tenant_id AND r.id = s.round_id
    JOIN awcms_ssk_approval_policy_steps ps
      ON ps.tenant_id = r.tenant_id AND ps.policy_id = r.policy_id
     AND ps.step_no = s.step_no
    WHERE s.tenant_id = NEW.tenant_id AND s.round_id = NEW.round_id
      AND ps.is_final
    LIMIT 1;

    IF v_final_unit IS NULL OR NOT EXISTS (
      SELECT 1 FROM awcms_ssk_office_holders h
      WHERE h.tenant_id = NEW.tenant_id AND h.unit_id = v_final_unit
        AND h.role_key = 'final_approver' AND h.tenant_user_id = v_actor
        AND h.revoked_at IS NULL AND h.effective_from <= now()
        AND (h.effective_to IS NULL OR h.effective_to > now())
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_OFFICE_HOLDER] only the holder of the final office revokes a document'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- At commit: a revoked document has a void number with its reason, and revoking an ST
-- left no live travel order and a revoked duty order (ALG-002).
CREATE OR REPLACE FUNCTION awcms_ssk_check_document_revocation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM awcms_ssk_document_numbers n
    WHERE n.tenant_id = NEW.tenant_id AND n.id = NEW.number_id
      AND n.status = 'void' AND n.void_reason = NEW.revoke_reason
  ) THEN
    RAISE EXCEPTION 'awcms_ssk: [NUMBER_FROZEN] the number of a revoked document is void with its reason'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.document_type = 'st' THEN
    IF EXISTS (
      SELECT 1 FROM awcms_ssk_documents x
      WHERE x.tenant_id = NEW.tenant_id AND x.duty_order_id = NEW.duty_order_id
        AND x.document_type = 'spd' AND x.status <> 'revoked'
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] revoking an ST revokes its travel orders'
        USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders o
      WHERE o.tenant_id = NEW.tenant_id AND o.id = NEW.duty_order_id
        AND o.status = 'revoked'
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] revoking an ST revokes its duty order'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER awcms_ssk_documents_revocation_check
  AFTER UPDATE ON awcms_ssk_documents
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.status = 'revoked' AND OLD.status <> 'revoked')
  EXECUTE FUNCTION awcms_ssk_check_document_revocation();

-- 6. The duty order: issue and revoke edges --------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_order_document_edges()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
BEGIN
  IF v_actor IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'issued' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM awcms_ssk_documents d
      JOIN awcms_ssk_duty_order_rounds r
        ON r.tenant_id = d.tenant_id AND r.id = d.round_id
      WHERE d.tenant_id = NEW.tenant_id AND d.duty_order_id = NEW.id
        AND d.document_type = 'st' AND d.status = 'issued'
        AND r.round_no = NEW.current_round AND d.created_by = v_actor
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [DOCUMENT_MISSING] a duty order is issued with its ST'
        USING ERRCODE = '55000';
    END IF;

    -- REQ-026: a travel order for every executor when the order has a cost.
    IF NEW.has_cost AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_order_members m
      WHERE m.tenant_id = NEW.tenant_id AND m.duty_order_id = NEW.id
        AND NOT EXISTS (
          SELECT 1 FROM awcms_ssk_documents d
          WHERE d.tenant_id = m.tenant_id AND d.duty_order_id = m.duty_order_id
            AND d.document_type = 'spd' AND d.member_id = m.id
            AND d.status = 'issued' AND d.created_by = v_actor
        )
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [DOCUMENT_MISSING] an order with a cost is issued with a travel order for every executor'
        USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.status = 'revoked' THEN
    IF NOT EXISTS (
      SELECT 1 FROM awcms_ssk_documents d
      WHERE d.tenant_id = NEW.tenant_id AND d.duty_order_id = NEW.id
        AND d.document_type = 'st' AND d.status = 'revoked'
        AND d.revoked_by = v_actor
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [DOCUMENT_MISSING] a duty order is revoked with its ST, by the same person'
        USING ERRCODE = '55000';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_orders_document_edges_guard
  BEFORE UPDATE OF status ON awcms_ssk_duty_orders
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_order_document_edges();
