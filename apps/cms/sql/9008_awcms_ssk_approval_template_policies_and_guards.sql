-- `ssk` approval flow and letter template policies and guard triggers (issue
-- S1/06, ADR-SSK-0002).
--
-- Rules written here, each one a second copy of a rule the API checks first
-- (docs/ssk/access-control.md section 1, layer 4):
--
--   * SCOPE of writes (REQ-029, REQ-032). The request opens its actor context with
--     the permission of the operation (`ssk.approval_policies.configure|publish`,
--     `ssk.document_templates.configure|publish`), so `ssk.scope_all` and
--     `ssk.scope_units` mean "what this write may touch". A flow belongs to an
--     organisation LEVEL, so a write is allowed where that level is one of the
--     levels of the units in scope. A template belongs to the whole tenant (it is
--     the same form for every institution), so any scope at all opens a write.
--     READ is open to any acting user; the API narrows each list to the scope of
--     its read permission.
--   * A version is written once and published once (SOD-05, SOD-06, REQ-029,
--     REQ-032): a draft is the only editable state and nothing edits it in place; a
--     published version never changes; publishing needs a publisher other than the
--     drafter, a version above every published one, an effective date not before the
--     previous version's, and, for a flow, valid steps.
--   * The steps of a version are written with the draft and never touched again.
--   * The body of a template is a list of structured blocks with a closed list of
--     values; text with angle brackets is refused (THR-013).
--
-- Guard failures carry a stable tag in the message, in square brackets, that the
-- API maps to the contract's error code.

-- 1. Helpers -----------------------------------------------------------------------
-- The organisation levels of the units the actor's scope reaches. It reads the units
-- table as the caller, so it sees what the caller's RLS allows and nothing else.
CREATE OR REPLACE FUNCTION awcms_ssk_scope_org_levels()
RETURNS text[]
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(array_agg(DISTINCT u.org_level), '{}'::text[])
  FROM awcms_ssk_units u
  WHERE u.tenant_id = current_setting('app.current_tenant_id')::uuid
    AND u.id = ANY (awcms_ssk_ctx_ids('ssk.scope_units'))
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_scope_org_levels() TO awcms_app;

-- The closed list of values a `field` block may name (a copy of the contract's
-- `TemplateBlock.placeholder`; `tests/ssk-template-blocks.test.ts` and the
-- integration test hold this function equal to the TypeScript constant).
CREATE OR REPLACE FUNCTION awcms_ssk_template_placeholders()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT ARRAY[
    'document.number', 'document.date', 'document.place',
    'unit.name', 'unit.address',
    'duty_order.basis', 'duty_order.purpose', 'duty_order.location',
    'duty_order.starts_on', 'duty_order.ends_on',
    'signer.name', 'signer.title', 'signer.rank', 'signer.employee_number'
  ]::text[]
$$;

-- One block: a heading or paragraph with plain text, a value from the closed list,
-- or one of the fixed sections. Nothing else, and no key beyond `kind`, `text` and
-- `placeholder` (THR-013: a template is not markup).
CREATE OR REPLACE FUNCTION awcms_ssk_template_block_valid(p_block jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT coalesce(
    CASE
      WHEN jsonb_typeof(p_block) IS DISTINCT FROM 'object' THEN false
      WHEN EXISTS (
        SELECT 1 FROM jsonb_object_keys(p_block) AS k(key)
        WHERE k.key NOT IN ('kind', 'text', 'placeholder')
      ) THEN false
      WHEN p_block ->> 'kind' IN ('heading', 'text') THEN
        jsonb_typeof(p_block -> 'text') = 'string'
        AND char_length(p_block ->> 'text') BETWEEN 1 AND 2000
        AND (p_block ->> 'text') !~ '[<>]'
        AND NOT (p_block ? 'placeholder')
      WHEN p_block ->> 'kind' = 'field' THEN
        jsonb_typeof(p_block -> 'placeholder') = 'string'
        AND (p_block ->> 'placeholder') = ANY (awcms_ssk_template_placeholders())
        AND NOT (p_block ? 'text')
      WHEN p_block ->> 'kind' IN (
        'letterhead', 'members', 'destinations', 'itinerary', 'initials', 'signature'
      ) THEN
        NOT (p_block ? 'text') AND NOT (p_block ? 'placeholder')
      ELSE false
    END,
    false
  )
$$;

CREATE OR REPLACE FUNCTION awcms_ssk_template_blocks_valid(p_body jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE
    WHEN jsonb_typeof(p_body) IS DISTINCT FROM 'array' THEN false
    WHEN jsonb_array_length(p_body) NOT BETWEEN 1 AND 60 THEN false
    ELSE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_body) AS e(block)
      WHERE NOT awcms_ssk_template_block_valid(e.block)
    )
  END
$$;

ALTER TABLE awcms_ssk_document_templates
  ADD CONSTRAINT awcms_ssk_document_templates_blocks_check
    CHECK (awcms_ssk_template_blocks_valid(body));

-- Whether the steps of a version make a flow that can be published: one to ten
-- steps numbered 1..n without a gap, exactly one final step, it is the last, and it
-- is always taken.
CREATE OR REPLACE FUNCTION awcms_ssk_policy_steps_valid(
  p_tenant_id uuid,
  p_policy_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  WITH s AS (
    SELECT step_no, is_final, condition
    FROM awcms_ssk_approval_policy_steps
    WHERE tenant_id = p_tenant_id AND policy_id = p_policy_id
  ),
  agg AS (
    SELECT count(*) AS n,
           min(step_no) AS lo,
           max(step_no) AS hi,
           count(*) FILTER (WHERE is_final) AS finals
    FROM s
  )
  SELECT coalesce(
    (
      agg.n BETWEEN 1 AND 10
      AND agg.lo = 1
      AND agg.hi = agg.n
      AND agg.finals = 1
      AND EXISTS (
        SELECT 1 FROM s
        WHERE s.is_final AND s.step_no = agg.hi AND s.condition = 'always'
      )
    ),
    false
  )
  FROM agg
$$;

GRANT EXECUTE ON FUNCTION awcms_ssk_policy_steps_valid(uuid, uuid) TO awcms_app;

-- 2. Policies of the approval flow --------------------------------------------------
CREATE POLICY awcms_ssk_approval_policies_tenant_isolation
  ON awcms_ssk_approval_policies
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_approval_policies_scope_read
  ON awcms_ssk_approval_policies
  AS RESTRICTIVE FOR SELECT
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

CREATE POLICY awcms_ssk_approval_policies_scope_insert
  ON awcms_ssk_approval_policies
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND created_by = (SELECT awcms_ssk_ctx_actor())
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR org_level = ANY ((SELECT awcms_ssk_scope_org_levels())::text[])
    )
  );

-- Publishing and retiring: the row is in the level of the actor's scope, and the
-- publisher written on it is the actor.
CREATE POLICY awcms_ssk_approval_policies_scope_update
  ON awcms_ssk_approval_policies
  AS RESTRICTIVE FOR UPDATE
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR org_level = ANY ((SELECT awcms_ssk_scope_org_levels())::text[])
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (published_by IS NULL OR published_by = (SELECT awcms_ssk_ctx_actor()))
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR org_level = ANY ((SELECT awcms_ssk_scope_org_levels())::text[])
    )
  );

CREATE POLICY awcms_ssk_approval_policy_steps_tenant_isolation
  ON awcms_ssk_approval_policy_steps
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_approval_policy_steps_scope_read
  ON awcms_ssk_approval_policy_steps
  AS RESTRICTIVE FOR SELECT
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

-- A step is written under a draft the actor wrote in this same scope: the parent
-- row is visible to the actor and carries the actor as its author.
CREATE POLICY awcms_ssk_approval_policy_steps_scope_insert
  ON awcms_ssk_approval_policy_steps
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM awcms_ssk_approval_policies p
      WHERE p.tenant_id = awcms_ssk_approval_policy_steps.tenant_id
        AND p.id = awcms_ssk_approval_policy_steps.policy_id
        AND p.created_by = (SELECT awcms_ssk_ctx_actor())
    )
  );

-- 3. Policies of the letter templates -------------------------------------------------
CREATE POLICY awcms_ssk_document_templates_tenant_isolation
  ON awcms_ssk_document_templates
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_document_templates_scope_read
  ON awcms_ssk_document_templates
  AS RESTRICTIVE FOR SELECT
  USING ((SELECT awcms_ssk_ctx_actor()) IS NOT NULL);

CREATE POLICY awcms_ssk_document_templates_scope_insert
  ON awcms_ssk_document_templates
  AS RESTRICTIVE FOR INSERT
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND created_by = (SELECT awcms_ssk_ctx_actor())
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR cardinality(awcms_ssk_ctx_ids('ssk.scope_units')) > 0
    )
  );

CREATE POLICY awcms_ssk_document_templates_scope_update
  ON awcms_ssk_document_templates
  AS RESTRICTIVE FOR UPDATE
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR cardinality(awcms_ssk_ctx_ids('ssk.scope_units')) > 0
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND (published_by IS NULL OR published_by = (SELECT awcms_ssk_ctx_actor()))
    AND (
      (SELECT awcms_ssk_ctx_flag('ssk.scope_all'))
      OR cardinality(awcms_ssk_ctx_ids('ssk.scope_units')) > 0
    )
  );

-- 4. Guard: a policy is written as a draft ----------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_policy_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.status <> 'draft' THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_NOT_DRAFT] a version is written as a draft and published later'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_approval_policies_insert_guard
  BEFORE INSERT ON awcms_ssk_approval_policies
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_policy_insert();

-- 5. Guard: a policy changes state only forward, and a published one never changes ------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_policy_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_latest integer;
  v_latest_date date;
BEGIN
  -- Only the state and the publication columns can ever change.
  IF (to_jsonb(NEW) - 'status' - 'effective_from' - 'published_by' - 'published_at')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'effective_from' - 'published_by' - 'published_at') THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] only the state of a version can change'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status = 'retired' THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] a retired version never changes'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status = 'published' THEN
    -- Withdrawn, with its publication left as it was; nothing else.
    IF NEW.status <> 'retired'
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.published_by IS DISTINCT FROM OLD.published_by
       OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] a published version cannot be changed; draft a new version'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  -- OLD.status = 'draft'
  IF NEW.status = 'draft' THEN
    IF NEW.effective_from IS NOT NULL OR NEW.published_by IS NOT NULL
       OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] a draft carries no publication'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status = 'retired' THEN
    RETURN NEW;
  END IF;

  -- draft -> published
  IF NEW.published_by IS NOT NULL AND NEW.published_by = OLD.created_by THEN
    RAISE EXCEPTION 'awcms_ssk: [SELF_DECISION] the person who drafted a flow does not publish it'
      USING ERRCODE = '23514';
  END IF;

  IF NOT awcms_ssk_policy_steps_valid(NEW.tenant_id, NEW.id) THEN
    RAISE EXCEPTION 'awcms_ssk: [FINAL_STEP_INVALID] a flow has one to ten steps, and its last step is the only final one and is always taken'
      USING ERRCODE = '23514';
  END IF;

  SELECT max(p.version), max(p.effective_from)
  INTO v_latest, v_latest_date
  FROM awcms_ssk_approval_policies p
  WHERE p.tenant_id = NEW.tenant_id
    AND p.org_level = NEW.org_level
    AND p.status = 'published';

  IF v_latest IS NOT NULL AND NEW.version <= v_latest THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_NOT_LATEST] a version below one already published cannot be published'
      USING ERRCODE = '55000';
  END IF;

  IF v_latest_date IS NOT NULL AND NEW.effective_from < v_latest_date THEN
    RAISE EXCEPTION 'awcms_ssk: [EFFECTIVE_BEFORE_PREVIOUS] a version cannot take effect before the one it follows'
      USING ERRCODE = '23514', DETAIL = v_latest_date::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_approval_policies_update_guard
  BEFORE UPDATE ON awcms_ssk_approval_policies
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_policy_update();

-- Publishing version N retires the drafts below it of the same level: they were
-- written against a flow that no longer is the latest, and none of them can be
-- published any more.
CREATE OR REPLACE FUNCTION awcms_ssk_retire_overtaken_policy_drafts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'published' THEN
    UPDATE awcms_ssk_approval_policies p
    SET status = 'retired'
    WHERE p.tenant_id = NEW.tenant_id
      AND p.org_level = NEW.org_level
      AND p.status = 'draft'
      AND p.version < NEW.version;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER awcms_ssk_approval_policies_retire_drafts
  AFTER UPDATE ON awcms_ssk_approval_policies
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_retire_overtaken_policy_drafts();

-- 6. Guard: the steps of a version are written once, with a draft -------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_policy_step_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_status text;
BEGIN
  SELECT p.status INTO v_status
  FROM awcms_ssk_approval_policies p
  WHERE p.tenant_id = NEW.tenant_id AND p.id = NEW.policy_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_NOT_FOUND] the version of a step is missing or not visible'
      USING ERRCODE = '23503';
  END IF;

  IF v_status <> 'draft' THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] the steps of a published version cannot change; draft a new version'
      USING ERRCODE = '55000';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_approval_policy_steps_insert_guard
  BEFORE INSERT ON awcms_ssk_approval_policy_steps
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_policy_step_insert();

-- Steps are inserted, never edited or removed (the privileges are revoked in
-- `sql/9007`; this is the second layer, and it holds for every role).
CREATE OR REPLACE FUNCTION awcms_ssk_reject_step_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] the steps of a version are written once; % is not allowed', TG_OP
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER awcms_ssk_approval_policy_steps_no_change
  BEFORE UPDATE OR DELETE ON awcms_ssk_approval_policy_steps
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_reject_step_mutation();

-- 7. Guards: a template is written as a draft, and changes state only forward --------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_template_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.status <> 'draft' THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_NOT_DRAFT] a version is written as a draft and published later'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_document_templates_insert_guard
  BEFORE INSERT ON awcms_ssk_document_templates
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_template_insert();

CREATE OR REPLACE FUNCTION awcms_ssk_guard_template_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_latest integer;
  v_latest_date date;
BEGIN
  IF (to_jsonb(NEW) - 'status' - 'effective_from' - 'published_by' - 'published_at')
     IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'effective_from' - 'published_by' - 'published_at') THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] only the state of a version can change'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status = 'retired' THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] a retired version never changes'
      USING ERRCODE = '55000';
  END IF;

  IF OLD.status = 'published' THEN
    IF NEW.status <> 'retired'
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.published_by IS DISTINCT FROM OLD.published_by
       OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] a published version cannot be changed; draft a new version'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status = 'draft' THEN
    IF NEW.effective_from IS NOT NULL OR NEW.published_by IS NOT NULL
       OR NEW.published_at IS NOT NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [VERSION_IMMUTABLE] a draft carries no publication'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

  IF NEW.status = 'retired' THEN
    RETURN NEW;
  END IF;

  -- draft -> published
  IF NEW.published_by IS NOT NULL AND NEW.published_by = OLD.created_by THEN
    RAISE EXCEPTION 'awcms_ssk: [SELF_DECISION] the person who drafted a template does not publish it'
      USING ERRCODE = '23514';
  END IF;

  SELECT max(t.version), max(t.effective_from)
  INTO v_latest, v_latest_date
  FROM awcms_ssk_document_templates t
  WHERE t.tenant_id = NEW.tenant_id
    AND t.document_type = NEW.document_type
    AND t.status = 'published';

  IF v_latest IS NOT NULL AND NEW.version <= v_latest THEN
    RAISE EXCEPTION 'awcms_ssk: [VERSION_NOT_LATEST] a version below one already published cannot be published'
      USING ERRCODE = '55000';
  END IF;

  IF v_latest_date IS NOT NULL AND NEW.effective_from < v_latest_date THEN
    RAISE EXCEPTION 'awcms_ssk: [EFFECTIVE_BEFORE_PREVIOUS] a version cannot take effect before the one it follows'
      USING ERRCODE = '23514', DETAIL = v_latest_date::text;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_document_templates_update_guard
  BEFORE UPDATE ON awcms_ssk_document_templates
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_template_update();

CREATE OR REPLACE FUNCTION awcms_ssk_retire_overtaken_template_drafts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'published' THEN
    UPDATE awcms_ssk_document_templates t
    SET status = 'retired'
    WHERE t.tenant_id = NEW.tenant_id
      AND t.document_type = NEW.document_type
      AND t.status = 'draft'
      AND t.version < NEW.version;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER awcms_ssk_document_templates_retire_drafts
  AFTER UPDATE ON awcms_ssk_document_templates
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_retire_overtaken_template_drafts();
