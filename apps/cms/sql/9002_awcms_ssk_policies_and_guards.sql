-- `ssk` row level security, actor context and guard triggers (issue S1/01,
-- ADR-SSK-0002; design explained in `src/modules/ssk/README.md` and
-- `docs/ssk/system-design.md` section 13).
--
-- ## The problem this solves
--
-- The platform sets exactly one thing on a connection, the tenant
-- (`app.current_tenant_id`). Tenant isolation alone is not enough for SSK: a
-- clerk of one health centre must not read the duty orders of another, and a
-- connection that carries no user at all (a forgotten filter, a maintenance
-- session, a bug) must read nothing.
--
-- ## The actor context
--
-- SSK data access sets transaction-local settings (`set_config(name, value, true)`)
-- that describe the acting user, computed on the server from the user's roles,
-- employment and the organisation tree. The policies below read them:
--
--   ssk.actor_id            the acting tenant user (uuid). Absent = no context.
--   ssk.scope_all           'on': every unit of the tenant (auditor).
--   ssk.scope_units         comma separated unit ids: the unit scope (own unit and
--                           descendants) or the institution scope (every unit of
--                           the institution), already expanded by the server.
--   ssk.scope_own           'on': rows the actor created ("milik").
--   ssk.scope_duty_orders   comma separated duty order ids the actor executes or
--                           is (or was) a step holder of ("milik" via membership,
--                           "langkah"), found by a probe read, see below.
--   ssk.probe               'on' only while the server runs that probe read.
--
-- Every setting is fail-closed: an absent, empty or unparseable value opens
-- nothing. A policy never trusts the tenant alone; it also requires an actor.
--
-- ## Why there is a probe
--
-- "Which duty orders do I execute, or hold a step of?" is itself a read of the
-- members and steps tables, whose policies say "visible if the duty order is
-- visible". That is a cycle if the duty order policy reads them back, and
-- PostgreSQL rejects a cyclic policy. So the duty order policy reads no other
-- table: it reads only the settings above. The ids that depend on membership are
-- found first, in the probe read, where those two tables (and the decisions
-- table) open the actor's own rows, and then written into `ssk.scope_duty_orders`.
-- The dependency graph is acyclic: units, office holders and the settings sit at
-- the bottom, duty orders and agendas read only settings, and everything else
-- reads its parent.
--
-- The settings are not a secret: any code that can open a transaction as the
-- application role can set any of them. They defend against the failures that do
-- happen (no context, wrong unit, a query that forgot its filter); the API checks
-- the permission and the scope on its own, before and after (docs/ssk/
-- access-control.md section 1), and the guard triggers below do not depend on it.

-- 1. Context readers -----------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_ctx_actor()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT nullif(current_setting('ssk.actor_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION awcms_ssk_ctx_flag(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(current_setting(p_name, true), '') = 'on'
$$;

CREATE OR REPLACE FUNCTION awcms_ssk_ctx_ids(p_name text)
RETURNS uuid[]
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(
    string_to_array(nullif(current_setting(p_name, true), ''), ',')::uuid[],
    '{}'::uuid[]
  )
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_ctx_actor() TO awcms_app;
GRANT EXECUTE ON FUNCTION awcms_ssk_ctx_flag(text) TO awcms_app;
GRANT EXECUTE ON FUNCTION awcms_ssk_ctx_ids(text) TO awcms_app;

-- 2. Policies -------------------------------------------------------------------
-- Each table has exactly two FOR ALL policies. The first is the canonical,
-- PERMISSIVE `*_tenant_isolation` policy that `security:readiness` pins on every
-- FORCE-RLS table. The second, `*_scope`, is RESTRICTIVE: restrictive policies are
-- AND-ed, so the scope can only narrow what tenant isolation allows and a second
-- permissive policy can never widen it. A write is allowed where the row is in the actor's scope (or under a visible
-- parent). `created_by` is NOT pinned to the actor in WITH CHECK, because a state
-- change on an existing row (a step opens, a document is revoked) is legitimately
-- made by someone other than the creator; it is pinned where the row is
-- append-only and written once (agenda events, rounds) and where it names the
-- decider (decisions).
-- Scalar subselects `(SELECT fn())` and `IN (SELECT unnest(fn()))` make PostgreSQL
-- evaluate each setting once per statement (an init plan or a hashed subplan)
-- instead of once per row.

-- Units and office holders are organisation structure: any acting user of the
-- tenant reads them (names on a duty order, who holds an office). Who may LIST or
-- change them is the API's permission and scope (ssk.units.*, ssk.office_holders.*).
CREATE POLICY awcms_ssk_units_tenant_isolation ON awcms_ssk_units
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_units_scope ON awcms_ssk_units
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
  );

CREATE POLICY awcms_ssk_office_holders_tenant_isolation ON awcms_ssk_office_holders
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_office_holders_scope ON awcms_ssk_office_holders
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
  );

-- Agendas: the unit scope, or the actor's own.
CREATE POLICY awcms_ssk_agendas_tenant_isolation ON awcms_ssk_agendas
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_agendas_scope ON awcms_ssk_agendas
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR unit_id IN (SELECT unnest(awcms_ssk_ctx_ids('ssk.scope_units')))
      OR ((SELECT awcms_ssk_ctx_flag('ssk.scope_own'))
          AND created_by = (SELECT awcms_ssk_ctx_actor()))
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

CREATE POLICY awcms_ssk_agenda_events_tenant_isolation ON awcms_ssk_agenda_events
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_agenda_events_scope ON awcms_ssk_agenda_events
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_agendas a
      WHERE a.tenant_id = awcms_ssk_agenda_events.tenant_id
        AND a.id = awcms_ssk_agenda_events.agenda_id
    )
  )
  WITH CHECK (
    created_by = (SELECT awcms_ssk_ctx_actor())
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_agendas a
      WHERE a.tenant_id = awcms_ssk_agenda_events.tenant_id
        AND a.id = awcms_ssk_agenda_events.agenda_id
    )
  );

-- Duty orders: reads the settings only (see the header). Writing is narrower than
-- reading: the ids found by the probe never open a write.
CREATE POLICY awcms_ssk_duty_orders_tenant_isolation ON awcms_ssk_duty_orders
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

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

-- Members: visible with the duty order, or, during the probe, the actor's own rows.
CREATE POLICY awcms_ssk_duty_order_members_tenant_isolation ON awcms_ssk_duty_order_members
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_duty_order_members_scope ON awcms_ssk_duty_order_members
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM awcms_ssk_duty_orders d
        WHERE d.tenant_id = awcms_ssk_duty_order_members.tenant_id
          AND d.id = awcms_ssk_duty_order_members.duty_order_id
      )
      OR (
        (SELECT awcms_ssk_ctx_flag('ssk.probe'))
        AND EXISTS (
          SELECT 1 FROM awcms_hr_employments e
          WHERE e.tenant_id = awcms_ssk_duty_order_members.tenant_id
            AND e.id = awcms_ssk_duty_order_members.employment_id
            AND e.tenant_user_id = (SELECT awcms_ssk_ctx_actor())
        )
      )
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_members.tenant_id
        AND d.id = awcms_ssk_duty_order_members.duty_order_id
    )
  );

CREATE POLICY awcms_ssk_duty_order_rounds_tenant_isolation ON awcms_ssk_duty_order_rounds
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_duty_order_rounds_scope ON awcms_ssk_duty_order_rounds
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_rounds.tenant_id
        AND d.id = awcms_ssk_duty_order_rounds.duty_order_id
    )
  )
  WITH CHECK (
    created_by = (SELECT awcms_ssk_ctx_actor())
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_duty_order_rounds.tenant_id
        AND d.id = awcms_ssk_duty_order_rounds.duty_order_id
    )
  );

-- Steps: visible with the duty order, or, during the probe, the steps the actor
-- holds (the step has arrived or passed, and the actor holds that office today) or
-- has decided.
CREATE POLICY awcms_ssk_approval_steps_tenant_isolation ON awcms_ssk_approval_steps
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_approval_steps_scope ON awcms_ssk_approval_steps
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM awcms_ssk_duty_orders d
        WHERE d.tenant_id = awcms_ssk_approval_steps.tenant_id
          AND d.id = awcms_ssk_approval_steps.duty_order_id
      )
      OR (
        (SELECT awcms_ssk_ctx_flag('ssk.probe'))
        AND (
          (
            state IN ('open', 'approved', 'returned', 'rejected', 'closed')
            AND EXISTS (
              SELECT 1 FROM awcms_ssk_office_holders h
              WHERE h.tenant_id = awcms_ssk_approval_steps.tenant_id
                AND h.unit_id = awcms_ssk_approval_steps.unit_id
                AND h.role_key = awcms_ssk_approval_steps.role_key
                AND h.tenant_user_id = (SELECT awcms_ssk_ctx_actor())
                AND h.revoked_at IS NULL
                AND h.effective_from <= now()
                AND (h.effective_to IS NULL OR h.effective_to > now())
            )
          )
          OR EXISTS (
            SELECT 1 FROM awcms_ssk_approval_decisions dd
            WHERE dd.tenant_id = awcms_ssk_approval_steps.tenant_id
              AND dd.step_id = awcms_ssk_approval_steps.id
              AND dd.decided_by = (SELECT awcms_ssk_ctx_actor())
          )
        )
      )
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_approval_steps.tenant_id
        AND d.id = awcms_ssk_approval_steps.duty_order_id
    )
  );

-- Decisions: visible with the duty order, or, during the probe, the actor's own.
-- A decision can only be written by the person it names.
CREATE POLICY awcms_ssk_approval_decisions_tenant_isolation ON awcms_ssk_approval_decisions
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_approval_decisions_scope ON awcms_ssk_approval_decisions
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM awcms_ssk_duty_order_rounds r
        WHERE r.tenant_id = awcms_ssk_approval_decisions.tenant_id
          AND r.id = awcms_ssk_approval_decisions.round_id
      )
      OR (
        (SELECT awcms_ssk_ctx_flag('ssk.probe'))
        AND decided_by = (SELECT awcms_ssk_ctx_actor())
      )
    )
  )
  WITH CHECK (
    decided_by = (SELECT awcms_ssk_ctx_actor())
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_order_rounds r
      WHERE r.tenant_id = awcms_ssk_approval_decisions.tenant_id
        AND r.id = awcms_ssk_approval_decisions.round_id
    )
  );

CREATE POLICY awcms_ssk_documents_tenant_isolation ON awcms_ssk_documents
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_documents_scope ON awcms_ssk_documents
  AS RESTRICTIVE FOR ALL
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_documents.tenant_id
        AND d.id = awcms_ssk_documents.duty_order_id
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_duty_orders d
      WHERE d.tenant_id = awcms_ssk_documents.tenant_id
        AND d.id = awcms_ssk_documents.duty_order_id
    )
  );

-- 3. Guard triggers ---------------------------------------------------------------
-- The guards read other SSK tables as the caller, under RLS. A guard that cannot
-- find the row it needs RAISES instead of passing: a hidden row must never read as
-- "no conflict".

-- 3.1 Append-only tables: no UPDATE and no DELETE, for anyone.
CREATE OR REPLACE FUNCTION awcms_ssk_reject_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'awcms_ssk: % is append-only; % is not allowed',
    TG_TABLE_NAME, TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_agenda_events_append_only
  BEFORE UPDATE OR DELETE ON awcms_ssk_agenda_events
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_mutation();
CREATE TRIGGER awcms_ssk_duty_order_rounds_append_only
  BEFORE UPDATE OR DELETE ON awcms_ssk_duty_order_rounds
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_mutation();
CREATE TRIGGER awcms_ssk_approval_decisions_append_only
  BEFORE UPDATE OR DELETE ON awcms_ssk_approval_decisions
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_mutation();

-- 3.2 A duty order's identity never changes.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_duty_order_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id
     OR NEW.tracking_code <> OLD.tracking_code
     OR NEW.unit_id <> OLD.unit_id
     OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION
      'awcms_ssk: the identity of a duty order (id, tracking code, unit, creator) cannot change'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_duty_orders_update_guard
  BEFORE UPDATE ON awcms_ssk_duty_orders
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_duty_order_update();

-- 3.3 A decision (SOD-01, SOD-02, content hash, authority). SOD-03 is the unique
-- key (round_id, decided_by) of sql/9001.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_decision_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_round_order uuid;
  v_round_hash text;
  v_round_creator uuid;
  v_order_creator uuid;
  v_step_round uuid;
  v_step_role text;
  v_step_unit uuid;
  v_step_state text;
  v_holder_user uuid;
  v_holder_role text;
  v_holder_unit uuid;
  v_holder_ok boolean;
BEGIN
  SELECT r.duty_order_id, r.content_sha256, r.created_by
    INTO v_round_order, v_round_hash, v_round_creator
  FROM awcms_ssk_duty_order_rounds r
  WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.round_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: the round of a decision is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  SELECT o.created_by INTO v_order_creator
  FROM awcms_ssk_duty_orders o
  WHERE o.tenant_id = NEW.tenant_id AND o.id = v_round_order;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: the duty order of a decision is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  -- SOD-01: whoever drafted or submitted the duty order does not decide it.
  IF NEW.decided_by IN (v_order_creator, v_round_creator) THEN
    RAISE EXCEPTION 'awcms_ssk: SOD-01 the creator of a duty order cannot decide it'
      USING ERRCODE = '23514';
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
    RAISE EXCEPTION 'awcms_ssk: SOD-02 an executor cannot decide the duty order they are assigned to'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.content_sha256 IS DISTINCT FROM v_round_hash THEN
    RAISE EXCEPTION 'awcms_ssk: the content seen by the decider is not the content of the round'
      USING ERRCODE = '23514';
  END IF;

  SELECT s.round_id, s.role_key, s.unit_id, s.state
    INTO v_step_round, v_step_role, v_step_unit, v_step_state
  FROM awcms_ssk_approval_steps s
  WHERE s.tenant_id = NEW.tenant_id AND s.id = NEW.step_id;

  IF NOT FOUND OR v_step_round IS DISTINCT FROM NEW.round_id THEN
    RAISE EXCEPTION 'awcms_ssk: the step of a decision is missing or belongs to another round'
      USING ERRCODE = '23503';
  END IF;

  -- Only the open step can be decided; the step moves on after the insert.
  IF v_step_state <> 'open' THEN
    RAISE EXCEPTION 'awcms_ssk: only the open step of a round can be decided'
      USING ERRCODE = '23514';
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
    RAISE EXCEPTION 'awcms_ssk: the decider does not hold the office of this step'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_approval_decisions_insert_guard
  BEFORE INSERT ON awcms_ssk_approval_decisions
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_decision_insert();

-- 3.4 A document: SOD-04 at issue time, and the content never changes afterwards.
CREATE OR REPLACE FUNCTION awcms_ssk_guard_document_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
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

CREATE TRIGGER awcms_ssk_documents_insert_guard
  BEFORE INSERT ON awcms_ssk_documents
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_document_insert();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_document_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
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
     OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'awcms_ssk: the content of an issued document cannot change'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_documents_update_guard
  BEFORE UPDATE ON awcms_ssk_documents
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_document_update();
