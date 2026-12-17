-- `ssk` agenda state machine, guards and events (issue S1/09, ADR-SSK-0002).
--
-- The rules of ALG-001 (docs/ssk/algoritma.md), written here as the second copy of
-- what the API checks first (docs/ssk/access-control.md section 1, layer 4). Every
-- rule holds for every role that can reach the table, not only for the code that
-- is calling today:
--
--   * An agenda is written as a draft by a member of its unit (the scope policy of
--     `sql/9002` already requires the unit to be in the scope of the actor's
--     `ssk.agendas.create`) and the actor is its creator.
--   * Only the creator changes a draft (`ssk.agendas.update`, scope "milik"), and
--     only while it is a draft: a proposed, confirmed, cancelled or completed
--     agenda keeps its content.
--   * draft -> proposed: the creator proposes it, with the required fields filled.
--   * proposed -> confirmed: a current office holder of the agenda's unit who is
--     NOT the creator (SOD-07). A creator who is also an officer is refused with
--     SELF_DECISION, and the refusal does not depend on the API.
--   * proposed -> draft (return): a current office holder of the unit, with a reason.
--   * draft, proposed or confirmed -> cancelled: the creator or a current office
--     holder of the unit, with a reason, and NO active duty order. An active duty
--     order is one whose status is not rejected, cancelled or revoked; the codes of
--     the duty orders that stop the cancellation travel in the error DETAIL, so a
--     person can be told which letter to resolve first.
--   * confirmed -> completed: only when the end time has passed.
--   * cancelled and completed agendas never change again.
--   * Every change of status writes one row to the append-only
--     `awcms_ssk_agenda_events`, from the guard itself, so no code path can move an
--     agenda without leaving the record. The reason of a return or a cancellation
--     comes from the transaction-local setting `ssk.agenda_reason`, which the API
--     sets just before the update and the trigger clears right after.
--   * The row version moves by one on every change (the API's optimistic lock).
--
-- "A current office holder of the unit" means a term row of the register of
-- `sql/9001` for that unit that is not revoked and is in force today, whatever its
-- role. ALG-001 names the first step of the approval flow of ALG-003 for that
-- unit; that resolution depends on the published flow and on open decision OD-02,
-- and is the open item recorded in the S1/09 report.
--
-- A write with no actor context is not an application write: row level security
-- already refuses every role it binds (the scope policy needs an actor), so only a
-- superuser or a migration reaches the guards that way. Those writes skip the rules
-- that name the actor (creator, officer, SOD-07) and still meet every rule about
-- the data (the state machine, the reason, the active duty order, the row version).
--
-- Guard failures carry a stable tag in the message, in square brackets, that the
-- API maps to the contract's error code.

-- 1. Content rules the first schema left out ------------------------------------------
-- The contract takes a title of 3 to 200 characters, a place of 2 to 200 and a
-- description of at most 2000. The first schema only required a title of at least
-- one character; no agenda row exists before this migration.
ALTER TABLE awcms_ssk_agendas
  ADD CONSTRAINT awcms_ssk_agendas_content_check
  CHECK (
    char_length(btrim(title)) BETWEEN 3 AND 200
    AND char_length(btrim(location_text)) BETWEEN 2 AND 200
    AND (description IS NULL OR char_length(description) <= 2000)
  );

-- The list of a month, in start order, is the screen's main read.
CREATE INDEX IF NOT EXISTS awcms_ssk_agendas_start_idx
  ON awcms_ssk_agendas (tenant_id, starts_at, id);

-- 2. Helpers ---------------------------------------------------------------------------
-- Is the user a current office holder of the unit (any role)? Reads the register as
-- the caller; every acting user may read it (`sql/9005`).
CREATE OR REPLACE FUNCTION awcms_ssk_is_unit_officer(
  p_tenant uuid, p_unit uuid, p_user uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM awcms_ssk_office_holders h
    WHERE h.tenant_id = p_tenant
      AND h.unit_id = p_unit
      AND h.tenant_user_id = p_user
      AND h.revoked_at IS NULL
      AND h.effective_from <= now()
      AND (h.effective_to IS NULL OR h.effective_to > now())
  )
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_is_unit_officer(uuid, uuid, uuid) TO awcms_app;

-- 3. Active duty orders of an agenda ---------------------------------------------------
-- The duty order policy shows an actor only the orders in the actor's own scope,
-- but the rule "an agenda with an active duty order is not cancelled" must count
-- every one of them, whoever created it. The function therefore opens the policy
-- for ONE agenda while it counts, by setting `ssk.agenda_probe` to that agenda's id
-- and restoring the previous value right after. It answers only for an agenda the
-- caller can already see, and it returns tracking codes (what the contract's
-- AGENDA_HAS_ACTIVE_ORDER error names), never a row.
CREATE OR REPLACE FUNCTION awcms_ssk_agenda_active_order_codes(p_agenda uuid)
RETURNS text[]
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_tenant uuid;
  v_previous text := coalesce(current_setting('ssk.agenda_probe', true), '');
  v_codes text[];
BEGIN
  SELECT a.tenant_id INTO v_tenant
  FROM awcms_ssk_agendas a
  WHERE a.id = p_agenda;

  IF v_tenant IS NULL THEN
    RETURN ARRAY[]::text[];
  END IF;

  PERFORM set_config('ssk.agenda_probe', p_agenda::text, true);

  SELECT coalesce(array_agg(d.tracking_code ORDER BY d.tracking_code), ARRAY[]::text[])
  INTO v_codes
  FROM awcms_ssk_duty_orders d
  WHERE d.tenant_id = v_tenant
    AND d.agenda_id = p_agenda
    AND d.status NOT IN ('rejected', 'cancelled', 'revoked');

  PERFORM set_config('ssk.agenda_probe', v_previous, true);

  RETURN v_codes;
END;
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_agenda_active_order_codes(uuid) TO awcms_app;

-- The duty order scope policy of `sql/9002` with one more way to READ a row: while
-- the function above counts the orders of one agenda. The write check is untouched,
-- so the setting never opens a write.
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

-- 4. Insert guard ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_agenda_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_unit_status text;
BEGIN
  IF v_actor IS NOT NULL AND NEW.created_by IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] an agenda is written in the name of its creator only'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.status <> 'draft' OR NEW.row_version <> 1 THEN
    RAISE EXCEPTION 'awcms_ssk: [AGENDA_NOT_DRAFT] an agenda is written as a draft, version 1'
      USING ERRCODE = '23514';
  END IF;

  SELECT u.status INTO v_unit_status
  FROM awcms_ssk_units u
  WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.unit_id;

  IF v_unit_status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'awcms_ssk: [UNIT_INACTIVE] an agenda takes an active unit'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_agendas_insert_guard
  BEFORE INSERT ON awcms_ssk_agendas
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_agenda_insert();

-- 5. Update guard: the state machine of ALG-001 --------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_agenda_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_reason text := nullif(btrim(coalesce(current_setting('ssk.agenda_reason', true), '')), '');
  v_content_changed boolean;
  v_codes text[];
  v_unit_status text;
BEGIN
  -- The identity of an agenda never changes.
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'awcms_ssk: [AGENDA_IMMUTABLE] the identity of an agenda never changes'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.row_version IS DISTINCT FROM OLD.row_version + 1 THEN
    RAISE EXCEPTION 'awcms_ssk: [ROW_VERSION] every change moves the row version by exactly one'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status IN ('cancelled', 'completed') THEN
    RAISE EXCEPTION 'awcms_ssk: [AGENDA_FINAL] a % agenda does not change again', OLD.status
      USING ERRCODE = '55000';
  END IF;

  v_content_changed :=
    (NEW.unit_id, NEW.title, NEW.description, NEW.starts_at, NEW.ends_at,
     NEW.location_text, NEW.region_code, NEW.region_dataset_id)
    IS DISTINCT FROM
    (OLD.unit_id, OLD.title, OLD.description, OLD.starts_at, OLD.ends_at,
     OLD.location_text, OLD.region_code, OLD.region_dataset_id);

  IF v_content_changed THEN
    IF OLD.status <> 'draft' OR NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'awcms_ssk: [AGENDA_NOT_DRAFT] only a draft agenda can change its content'
        USING ERRCODE = '55000';
    END IF;

    IF v_actor IS NOT NULL AND v_actor IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator changes a draft'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.unit_id IS DISTINCT FROM OLD.unit_id THEN
      SELECT u.status INTO v_unit_status
      FROM awcms_ssk_units u
      WHERE u.tenant_id = NEW.tenant_id AND u.id = NEW.unit_id;

      IF v_unit_status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'awcms_ssk: [UNIT_INACTIVE] an agenda takes an active unit'
          USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  IF NEW.status = OLD.status THEN
    -- A change that keeps the status is a change of a draft by its creator.
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'awcms_ssk: [AGENDA_NOT_DRAFT] only a draft agenda can be changed'
        USING ERRCODE = '55000';
    END IF;

    IF v_actor IS NOT NULL AND v_actor IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator changes a draft'
        USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
  END IF;

  -- A change of status never carries a content change: the content check above
  -- already refused any content change that is not a draft staying a draft.

  IF OLD.status = 'draft' AND NEW.status = 'proposed' THEN
    IF v_actor IS NOT NULL AND v_actor IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_CREATOR] only the creator proposes a draft'
        USING ERRCODE = '42501';
    END IF;

    IF char_length(btrim(NEW.title)) < 3
       OR char_length(btrim(NEW.location_text)) < 2 THEN
      RAISE EXCEPTION 'awcms_ssk: [REQUIRED_FIELDS] a proposal needs a title and a place'
        USING ERRCODE = '23514';
    END IF;

  ELSIF OLD.status = 'proposed' AND NEW.status = 'confirmed' THEN
    IF v_actor IS NOT NULL AND v_actor IS NOT DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'awcms_ssk: [SELF_DECISION] the creator of an agenda does not confirm it (SOD-07)'
        USING ERRCODE = '42501';
    END IF;

    IF v_actor IS NOT NULL
       AND NOT awcms_ssk_is_unit_officer(OLD.tenant_id, OLD.unit_id, v_actor) THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_OFFICE_HOLDER] only a current office holder of the unit confirms its agenda'
        USING ERRCODE = '42501';
    END IF;

  ELSIF OLD.status = 'proposed' AND NEW.status = 'draft' THEN
    IF v_actor IS NOT NULL
       AND NOT awcms_ssk_is_unit_officer(OLD.tenant_id, OLD.unit_id, v_actor) THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_OFFICE_HOLDER] only a current office holder of the unit returns its agenda'
        USING ERRCODE = '42501';
    END IF;

    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [REASON_REQUIRED] returning an agenda needs a reason'
        USING ERRCODE = '23514';
    END IF;

  ELSIF OLD.status IN ('draft', 'proposed', 'confirmed') AND NEW.status = 'cancelled' THEN
    IF v_actor IS NOT NULL AND v_actor IS DISTINCT FROM OLD.created_by
       AND NOT awcms_ssk_is_unit_officer(OLD.tenant_id, OLD.unit_id, v_actor) THEN
      RAISE EXCEPTION 'awcms_ssk: [CANCEL_NOT_ALLOWED] only the creator or an office holder of the unit cancels an agenda'
        USING ERRCODE = '42501';
    END IF;

    IF v_reason IS NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [REASON_REQUIRED] cancelling an agenda needs a reason'
        USING ERRCODE = '23514';
    END IF;

    v_codes := awcms_ssk_agenda_active_order_codes(OLD.id);

    IF cardinality(v_codes) > 0 THEN
      RAISE EXCEPTION 'awcms_ssk: [AGENDA_HAS_ACTIVE_ORDER] an agenda with an active duty order is not cancelled'
        USING ERRCODE = '55000', DETAIL = array_to_string(v_codes, ',');
    END IF;

  ELSIF OLD.status = 'confirmed' AND NEW.status = 'completed' THEN
    IF NEW.ends_at > now() THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_ENDED] an agenda is completed only after its end time'
        USING ERRCODE = '55000';
    END IF;

  ELSE
    RAISE EXCEPTION 'awcms_ssk: [INVALID_TRANSITION] an agenda cannot go from % to %', OLD.status, NEW.status
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_agendas_update_guard
  BEFORE UPDATE ON awcms_ssk_agendas
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_agenda_update();

-- 6. Events: one row per change of status, written by the database ------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_record_agenda_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_reason text := nullif(btrim(coalesce(current_setting('ssk.agenda_reason', true), '')), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO awcms_ssk_agenda_events (
      tenant_id, agenda_id, from_status, to_status, reason, created_by
    )
    VALUES (NEW.tenant_id, NEW.id, NULL, NEW.status, NULL, NEW.created_by);

    RETURN NULL;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO awcms_ssk_agenda_events (
      tenant_id, agenda_id, from_status, to_status, reason, created_by
    )
    VALUES (
      NEW.tenant_id, NEW.id, OLD.status, NEW.status,
      -- Only a return and a cancellation carry a reason (the table CHECK holds
      -- the same rule); the setting is cleared either way.
      CASE WHEN NEW.status = 'cancelled'
             OR (OLD.status = 'proposed' AND NEW.status = 'draft')
           THEN v_reason END,
      coalesce(awcms_ssk_ctx_actor(), NEW.created_by)
    );
  END IF;

  PERFORM set_config('ssk.agenda_reason', '', true);

  RETURN NULL;
END;
$$;

CREATE TRIGGER awcms_ssk_agendas_record_event
  AFTER INSERT OR UPDATE ON awcms_ssk_agendas
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_record_agenda_event();
