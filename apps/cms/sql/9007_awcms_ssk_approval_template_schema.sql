-- `ssk` approval flow and letter template schema (issue S1/06, ADR-SSK-0002):
-- the three tables of REQ-029 and REQ-032, and the two foreign keys `sql/9001`
-- left open for them.
--
-- Source of truth for columns and rules: `docs/ssk/spec/data-model.yaml`. Row level
-- security policies and the guard triggers are in `sql/9008`; this file creates the
-- tables, constraints and indexes, turns RLS on (ENABLE and FORCE) and sets the
-- privileges. `sql/9001` to `sql/9005` are applied migrations and are not edited.
--
-- ## What a version is
--
-- A policy (the approval flow of one organisation level) and a template (the form
-- of the duty letter or the travel order) are both VERSIONED records: a draft is
-- written, another administrator publishes it, and from then on it never changes.
-- A change is a new version. The version number rises by one within its group (the
-- organisation level, the letter type) and is never reused, so a number names one
-- text for good. `effective_from` is the first day the version applies; which
-- version applies on a given day is the published one with the latest
-- `effective_from` not after that day (the highest version on a tie).
--
-- ## Separation of duties (SOD-05, SOD-06)
--
-- `published_by <> created_by` is a CHECK here and again a trigger in `sql/9008`,
-- and the API refuses it first with `403 SELF_DECISION`.
--
-- ## Values that wait for the owner
--
-- Nothing here locks one. The flow of each level (OD-02), the signer title of a
-- travel order (OD-04) and the waiting time (OD-07) are data the administrator
-- writes; the only numeric bounds are the contract's (at most 10 steps, at most 60
-- blocks).
--
-- ## Tenancy and privileges
--
-- Every table carries `tenant_id` and `UNIQUE (tenant_id, id)`, and every reference
-- is a composite `(tenant_id, ...)` key. `awcms_app` gets no DELETE or TRUNCATE; the
-- steps table is insert-only (no UPDATE either). `awcms_worker` gets nothing: no
-- SSK job exists.

-- 1. Approval policies: one version of the flow of one organisation level ---------
CREATE TABLE IF NOT EXISTS awcms_ssk_approval_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  org_level text NOT NULL,
  version integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  effective_from date,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  published_by uuid,
  published_at timestamptz,
  CONSTRAINT awcms_ssk_approval_policies_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_policies_version_key
    UNIQUE (tenant_id, org_level, version),
  CONSTRAINT awcms_ssk_approval_policies_org_level_check
    CHECK (org_level IN ('dinas', 'puskesmas', 'rumah_sakit', 'uptd')),
  CONSTRAINT awcms_ssk_approval_policies_version_check CHECK (version >= 1),
  CONSTRAINT awcms_ssk_approval_policies_status_check
    CHECK (status IN ('draft', 'published', 'retired')),
  -- A draft carries no publication; a published version carries all of it; a
  -- retired one is either a draft that was overtaken (nothing) or a published one
  -- that was withdrawn (all of it).
  CONSTRAINT awcms_ssk_approval_policies_publication_check
    CHECK (
      (status = 'draft'
        AND effective_from IS NULL AND published_by IS NULL AND published_at IS NULL)
      OR (status = 'published'
        AND effective_from IS NOT NULL AND published_by IS NOT NULL
        AND published_at IS NOT NULL)
      OR (status = 'retired'
        AND (effective_from IS NULL) = (published_by IS NULL)
        AND (published_by IS NULL) = (published_at IS NULL))
    ),
  -- SOD-05: whoever drafted a flow does not publish it.
  CONSTRAINT awcms_ssk_approval_policies_sod_check
    CHECK (published_by IS NULL OR published_by <> created_by),
  CONSTRAINT awcms_ssk_approval_policies_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_policies_published_by_fkey
    FOREIGN KEY (tenant_id, published_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- The version in force on a day: the latest `effective_from` not after it.
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_policies_effective_idx
  ON awcms_ssk_approval_policies (tenant_id, org_level, effective_from DESC, version DESC)
  WHERE status = 'published';
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_policies_created_by_idx
  ON awcms_ssk_approval_policies (tenant_id, created_by);
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_policies_published_by_idx
  ON awcms_ssk_approval_policies (tenant_id, published_by)
  WHERE published_by IS NOT NULL;

-- 2. Approval policy steps: the steps of one version -------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_approval_policy_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  policy_id uuid NOT NULL,
  step_no smallint NOT NULL,
  -- The five roles of the office holder register (`sql/9001`); the contract's
  -- `commitment_officer` is not storable yet.
  role_key text NOT NULL,
  unit_source text NOT NULL,
  condition text NOT NULL,
  is_final boolean NOT NULL,
  max_wait_work_days smallint,
  CONSTRAINT awcms_ssk_approval_policy_steps_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_policy_steps_no_key UNIQUE (policy_id, step_no),
  CONSTRAINT awcms_ssk_approval_policy_steps_no_check
    CHECK (step_no BETWEEN 1 AND 10),
  CONSTRAINT awcms_ssk_approval_policy_steps_role_check
    CHECK (role_key IN ('unit_head', 'secretary', 'admin_head',
                        'finance_verifier', 'final_approver')),
  CONSTRAINT awcms_ssk_approval_policy_steps_unit_source_check
    CHECK (unit_source IN ('own_unit', 'parent_unit', 'institution')),
  CONSTRAINT awcms_ssk_approval_policy_steps_condition_check
    CHECK (condition IN ('always', 'has_cost', 'from_subunit')),
  -- The final step is always taken.
  CONSTRAINT awcms_ssk_approval_policy_steps_final_check
    CHECK (NOT is_final OR condition = 'always'),
  CONSTRAINT awcms_ssk_approval_policy_steps_wait_check
    CHECK (max_wait_work_days IS NULL OR max_wait_work_days >= 1),
  CONSTRAINT awcms_ssk_approval_policy_steps_policy_fkey
    FOREIGN KEY (tenant_id, policy_id)
    REFERENCES awcms_ssk_approval_policies (tenant_id, id)
);

-- One final step per version. That it is the LAST one is checked at publication.
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_approval_policy_steps_final_key
  ON awcms_ssk_approval_policy_steps (tenant_id, policy_id)
  WHERE is_final;

-- 3. Document templates: one version of the letter form of one type ------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_document_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  document_type text NOT NULL,
  version integer NOT NULL,
  status text NOT NULL DEFAULT 'draft',
  -- A list of structured blocks, never markup; see `awcms_ssk_template_blocks_valid`
  -- in `sql/9008`.
  body jsonb NOT NULL,
  legal_basis text NOT NULL,
  signer_title text,
  effective_from date,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  published_by uuid,
  published_at timestamptz,
  CONSTRAINT awcms_ssk_document_templates_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_document_templates_version_key
    UNIQUE (tenant_id, document_type, version),
  CONSTRAINT awcms_ssk_document_templates_type_check
    CHECK (document_type IN ('st', 'spd')),
  CONSTRAINT awcms_ssk_document_templates_version_check CHECK (version >= 1),
  CONSTRAINT awcms_ssk_document_templates_status_check
    CHECK (status IN ('draft', 'published', 'retired')),
  CONSTRAINT awcms_ssk_document_templates_legal_basis_check
    CHECK (char_length(legal_basis) BETWEEN 3 AND 160),
  -- Only a travel order has a signer title (OD-04 decides what it says).
  CONSTRAINT awcms_ssk_document_templates_signer_title_check
    CHECK (
      signer_title IS NULL
      OR (document_type = 'spd' AND char_length(signer_title) BETWEEN 1 AND 80)
    ),
  CONSTRAINT awcms_ssk_document_templates_publication_check
    CHECK (
      (status = 'draft'
        AND effective_from IS NULL AND published_by IS NULL AND published_at IS NULL)
      OR (status = 'published'
        AND effective_from IS NOT NULL AND published_by IS NOT NULL
        AND published_at IS NOT NULL)
      OR (status = 'retired'
        AND (effective_from IS NULL) = (published_by IS NULL)
        AND (published_by IS NULL) = (published_at IS NULL))
    ),
  -- SOD-06: whoever drafted a template does not publish it.
  CONSTRAINT awcms_ssk_document_templates_sod_check
    CHECK (published_by IS NULL OR published_by <> created_by),
  CONSTRAINT awcms_ssk_document_templates_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id),
  CONSTRAINT awcms_ssk_document_templates_published_by_fkey
    FOREIGN KEY (tenant_id, published_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_document_templates_effective_idx
  ON awcms_ssk_document_templates (tenant_id, document_type, effective_from DESC, version DESC)
  WHERE status = 'published';
CREATE INDEX IF NOT EXISTS awcms_ssk_document_templates_created_by_idx
  ON awcms_ssk_document_templates (tenant_id, created_by);
CREATE INDEX IF NOT EXISTS awcms_ssk_document_templates_published_by_idx
  ON awcms_ssk_document_templates (tenant_id, published_by)
  WHERE published_by IS NOT NULL;

-- 4. The two keys `sql/9001` left open ---------------------------------------------
-- A round names the flow version it was submitted under, and a document names the
-- template version it was issued with. Both are written once and never change, so
-- a letter always carries the version it started with (REQ-029, REQ-032).
ALTER TABLE awcms_ssk_duty_order_rounds
  ADD CONSTRAINT awcms_ssk_duty_order_rounds_policy_fkey
    FOREIGN KEY (tenant_id, policy_id)
    REFERENCES awcms_ssk_approval_policies (tenant_id, id);
ALTER TABLE awcms_ssk_documents
  ADD CONSTRAINT awcms_ssk_documents_template_fkey
    FOREIGN KEY (tenant_id, template_id)
    REFERENCES awcms_ssk_document_templates (tenant_id, id);

CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_rounds_policy_idx
  ON awcms_ssk_duty_order_rounds (tenant_id, policy_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_documents_template_idx
  ON awcms_ssk_documents (tenant_id, template_id);

-- 5. RLS on, always: ENABLE and FORCE, before any policy exists ----------------------
ALTER TABLE awcms_ssk_approval_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_approval_policies FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_approval_policy_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_approval_policy_steps FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_document_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_document_templates FORCE ROW LEVEL SECURITY;

-- 6. Privileges --------------------------------------------------------------------
-- A version is published by an UPDATE of its own row, so policies and templates keep
-- UPDATE; nothing is ever deleted. The steps of a version are written once with it.
REVOKE DELETE, TRUNCATE ON
  awcms_ssk_approval_policies, awcms_ssk_document_templates FROM awcms_app;
REVOKE UPDATE, DELETE, TRUNCATE ON awcms_ssk_approval_policy_steps FROM awcms_app;
REVOKE ALL ON
  awcms_ssk_approval_policies, awcms_ssk_approval_policy_steps,
  awcms_ssk_document_templates
FROM awcms_worker;
