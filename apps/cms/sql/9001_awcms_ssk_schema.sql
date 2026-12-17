-- `ssk` module schema, first slice (issue S1/01, ADR-SSK-0002).
--
-- Source of truth for columns, classes and rules: `docs/ssk/spec/data-model.yaml`.
-- Row level security policies, the actor-context helpers and the guard triggers
-- are in `sql/9002`; this file only creates the tables, constraints, indexes and
-- privileges, and turns RLS on (ENABLE and FORCE) so that no table is ever
-- readable between this file and the next one.
--
-- ## What is here and what is not
--
-- The tables the access proof needs: units, office holders, agendas and their
-- event history, duty orders (ST) with members, rounds, steps and decisions, and
-- documents. Everything else of the data model (policies, templates, number
-- ledger, cost lines, destinations, partners, guestbook) arrives with the issue
-- that builds its feature.
--
-- Three columns reference tables that do not exist yet, so they are plain
-- `uuid` columns today and receive their foreign key in the migration of the
-- issue that creates the target table (FK added then, never edited here):
--
--   * awcms_ssk_duty_order_rounds.policy_id    -> awcms_ssk_approval_policies (S1/06)
--   * awcms_ssk_documents.number_id            -> awcms_ssk_document_numbers  (S1/19)
--   * awcms_ssk_documents.template_id          -> awcms_ssk_document_templates (S1/06)
--
-- ## Values that wait for the owner (docs/ssk/riset/s1-draf-issue.md section 3)
--
-- Nothing below locks an undecided value: `unit_kind` has no list CHECK (the
-- kinds with status `usulan` in `spec/organization.yaml` wait for OD-02, and the
-- parent-kind rule is the S1/03 trigger), the letter code has only a length
-- bound, and `tracking_code` has no format.
--
-- ## Tenancy
--
-- Every table carries `tenant_id` and a `UNIQUE (tenant_id, id)` key, and every
-- reference between tables is a composite `(tenant_id, ...)` foreign key, so a
-- row can never point into another tenant even if RLS were off.
--
-- ## Privileges
--
-- `awcms_app` gets no DELETE or TRUNCATE anywhere (a record ends by status), and
-- no UPDATE on the append-only tables. `awcms_worker` gets nothing: no SSK job
-- exists yet, and a grant is added by the issue that adds one.

-- 1. Units: the SSK layer over awcms_offices ---------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  office_id uuid NOT NULL,
  -- The top unit of the institution (dinas or UPTD): the base of institution scope.
  institution_office_id uuid NOT NULL,
  unit_kind text NOT NULL,
  org_level text NOT NULL,
  letter_code text NOT NULL,
  letterhead_address text,
  letterhead_contact text,
  logo_media_id uuid,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_units_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_units_office_key UNIQUE (tenant_id, office_id),
  CONSTRAINT awcms_ssk_units_org_level_check
    CHECK (org_level IN ('dinas', 'puskesmas', 'rumah_sakit', 'uptd')),
  CONSTRAINT awcms_ssk_units_status_check
    CHECK (status IN ('active', 'inactive')),
  CONSTRAINT awcms_ssk_units_kind_check
    CHECK (char_length(unit_kind) BETWEEN 1 AND 60),
  CONSTRAINT awcms_ssk_units_letter_code_check
    CHECK (char_length(letter_code) BETWEEN 1 AND 60),
  CONSTRAINT awcms_ssk_units_office_fkey
    FOREIGN KEY (tenant_id, office_id)
    REFERENCES awcms_offices (tenant_id, id),
  CONSTRAINT awcms_ssk_units_institution_fkey
    FOREIGN KEY (tenant_id, institution_office_id)
    REFERENCES awcms_offices (tenant_id, id),
  CONSTRAINT awcms_ssk_units_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_units_letter_code_key
  ON awcms_ssk_units (tenant_id, letter_code)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS awcms_ssk_units_institution_idx
  ON awcms_ssk_units (tenant_id, institution_office_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_units_created_by_idx
  ON awcms_ssk_units (tenant_id, created_by);

-- 2. Office holders: who holds which approval office, in what capacity --------
CREATE TABLE IF NOT EXISTS awcms_ssk_office_holders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  unit_id uuid NOT NULL,
  role_key text NOT NULL,
  tenant_user_id uuid NOT NULL,
  capacity text NOT NULL,
  decree_ref text NOT NULL,
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  revoked_at timestamptz,
  revoke_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_office_holders_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_office_holders_role_check
    CHECK (role_key IN ('unit_head', 'secretary', 'admin_head',
                        'finance_verifier', 'final_approver')),
  CONSTRAINT awcms_ssk_office_holders_capacity_check
    CHECK (capacity IN ('definitive', 'acting_vacant', 'acting_absent')),
  CONSTRAINT awcms_ssk_office_holders_decree_check
    CHECK (char_length(decree_ref) BETWEEN 1 AND 200),
  CONSTRAINT awcms_ssk_office_holders_range_check
    CHECK (effective_to IS NULL OR effective_to > effective_from),
  -- Plt and Plh always have an end date.
  CONSTRAINT awcms_ssk_office_holders_acting_end_check
    CHECK (capacity = 'definitive' OR effective_to IS NOT NULL),
  CONSTRAINT awcms_ssk_office_holders_revoke_check
    CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL)),
  CONSTRAINT awcms_ssk_office_holders_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_office_holders_user_fkey
    FOREIGN KEY (tenant_id, tenant_user_id)
    REFERENCES awcms_tenant_users (tenant_id, id),
  CONSTRAINT awcms_ssk_office_holders_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- One open-ended definitive holder per unit and office. The full "no overlap in
-- time" rule of the spec (an EXCLUDE constraint, REQ-031) belongs to S1/03.
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_office_holders_open_definitive_key
  ON awcms_ssk_office_holders (tenant_id, unit_id, role_key)
  WHERE capacity = 'definitive' AND effective_to IS NULL AND revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS awcms_ssk_office_holders_unit_idx
  ON awcms_ssk_office_holders (tenant_id, unit_id, role_key);
CREATE INDEX IF NOT EXISTS awcms_ssk_office_holders_user_idx
  ON awcms_ssk_office_holders (tenant_id, tenant_user_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_office_holders_created_by_idx
  ON awcms_ssk_office_holders (tenant_id, created_by);

-- 3. Agendas -----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_agendas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  unit_id uuid NOT NULL,
  title text NOT NULL,
  description text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  location_text text NOT NULL,
  region_code text,
  region_dataset_id uuid,
  status text NOT NULL DEFAULT 'draft',
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_agendas_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_agendas_title_check
    CHECK (char_length(title) BETWEEN 1 AND 200),
  CONSTRAINT awcms_ssk_agendas_range_check CHECK (ends_at > starts_at),
  CONSTRAINT awcms_ssk_agendas_status_check
    CHECK (status IN ('draft', 'proposed', 'confirmed', 'cancelled', 'completed')),
  CONSTRAINT awcms_ssk_agendas_row_version_check CHECK (row_version >= 1),
  CONSTRAINT awcms_ssk_agendas_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_agendas_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_agendas_unit_idx
  ON awcms_ssk_agendas (tenant_id, unit_id, starts_at DESC);
CREATE INDEX IF NOT EXISTS awcms_ssk_agendas_created_by_idx
  ON awcms_ssk_agendas (tenant_id, created_by);

-- 4. Agenda events: status history, append-only --------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_agenda_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  agenda_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_agenda_events_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_agenda_events_status_check
    CHECK (to_status IN ('draft', 'proposed', 'confirmed', 'cancelled', 'completed')
           AND (from_status IS NULL
                OR from_status IN ('draft', 'proposed', 'confirmed', 'cancelled', 'completed'))),
  -- A reason is mandatory for sending a proposal back and for cancelling.
  CONSTRAINT awcms_ssk_agenda_events_reason_check
    CHECK (NOT ((from_status = 'proposed' AND to_status = 'draft')
                OR to_status = 'cancelled')
           OR char_length(btrim(coalesce(reason, ''))) > 0),
  CONSTRAINT awcms_ssk_agenda_events_agenda_fkey
    FOREIGN KEY (tenant_id, agenda_id)
    REFERENCES awcms_ssk_agendas (tenant_id, id),
  CONSTRAINT awcms_ssk_agenda_events_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_agenda_events_agenda_idx
  ON awcms_ssk_agenda_events (tenant_id, agenda_id, created_at);
CREATE INDEX IF NOT EXISTS awcms_ssk_agenda_events_created_by_idx
  ON awcms_ssk_agenda_events (tenant_id, created_by);

-- 5. Duty orders (ST) ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_duty_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  -- Random lookup code, deliberately not the letter number.
  tracking_code text NOT NULL,
  unit_id uuid NOT NULL,
  agenda_id uuid,
  agenda_snapshot jsonb,
  title text NOT NULL,
  task_text text NOT NULL,
  basis_text text,
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  depart_from text,
  transport_mode text,
  has_cost boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft',
  current_round smallint NOT NULL DEFAULT 0,
  row_version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_duty_orders_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_orders_tracking_code_key
    UNIQUE (tenant_id, tracking_code),
  CONSTRAINT awcms_ssk_duty_orders_tracking_code_check
    CHECK (char_length(tracking_code) BETWEEN 1 AND 40),
  CONSTRAINT awcms_ssk_duty_orders_status_check
    CHECK (status IN ('draft', 'in_review', 'returned', 'approved', 'issued',
                      'signed', 'rejected', 'cancelled', 'revoked')),
  CONSTRAINT awcms_ssk_duty_orders_dates_check CHECK (ends_on >= starts_on),
  CONSTRAINT awcms_ssk_duty_orders_round_check CHECK (current_round >= 0),
  CONSTRAINT awcms_ssk_duty_orders_row_version_check CHECK (row_version >= 1),
  -- The spec requires a basis or an agenda "since in_review"; a draft and a
  -- cancelled draft may still lack both.
  CONSTRAINT awcms_ssk_duty_orders_basis_check
    CHECK (status IN ('draft', 'cancelled')
           OR basis_text IS NOT NULL OR agenda_id IS NOT NULL),
  CONSTRAINT awcms_ssk_duty_orders_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_orders_agenda_fkey
    FOREIGN KEY (tenant_id, agenda_id)
    REFERENCES awcms_ssk_agendas (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_orders_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_duty_orders_list_idx
  ON awcms_ssk_duty_orders (tenant_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_orders_unit_idx
  ON awcms_ssk_duty_orders (tenant_id, unit_id, created_at DESC);
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_orders_agenda_idx
  ON awcms_ssk_duty_orders (tenant_id, agenda_id) WHERE agenda_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_orders_created_by_idx
  ON awcms_ssk_duty_orders (tenant_id, created_by);

-- 6. Duty order members: the executors ------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_duty_order_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  duty_order_id uuid NOT NULL,
  -- The person is read from hr_workforce through this id; no name or NIP is copied.
  employment_id uuid NOT NULL,
  is_lead boolean NOT NULL DEFAULT false,
  sort_no smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_duty_order_members_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_members_employment_key
    UNIQUE (duty_order_id, employment_id),
  CONSTRAINT awcms_ssk_duty_order_members_sort_check CHECK (sort_no >= 1),
  CONSTRAINT awcms_ssk_duty_order_members_duty_order_fkey
    FOREIGN KEY (tenant_id, duty_order_id)
    REFERENCES awcms_ssk_duty_orders (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_members_employment_fkey
    FOREIGN KEY (tenant_id, employment_id)
    REFERENCES awcms_hr_employments (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_members_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- At most one team lead per duty order.
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_duty_order_members_one_lead_key
  ON awcms_ssk_duty_order_members (duty_order_id) WHERE is_lead;
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_members_employment_idx
  ON awcms_ssk_duty_order_members (tenant_id, employment_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_members_created_by_idx
  ON awcms_ssk_duty_order_members (tenant_id, created_by);

-- 7. Duty order rounds: one submission, the full snapshot that was reviewed ------
CREATE TABLE IF NOT EXISTS awcms_ssk_duty_order_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  duty_order_id uuid NOT NULL,
  round_no smallint NOT NULL,
  -- FK to awcms_ssk_approval_policies is added by S1/06.
  policy_id uuid NOT NULL,
  snapshot jsonb NOT NULL,
  content_sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_duty_order_rounds_tenant_id_key UNIQUE (tenant_id, id),
  -- The target of the composite key that steps use to prove their duty order.
  CONSTRAINT awcms_ssk_duty_order_rounds_with_order_key
    UNIQUE (tenant_id, id, duty_order_id),
  CONSTRAINT awcms_ssk_duty_order_rounds_no_key UNIQUE (duty_order_id, round_no),
  CONSTRAINT awcms_ssk_duty_order_rounds_no_check CHECK (round_no >= 1),
  CONSTRAINT awcms_ssk_duty_order_rounds_hash_check
    CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT awcms_ssk_duty_order_rounds_duty_order_fkey
    FOREIGN KEY (tenant_id, duty_order_id)
    REFERENCES awcms_ssk_duty_orders (tenant_id, id),
  CONSTRAINT awcms_ssk_duty_order_rounds_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_duty_order_rounds_created_by_idx
  ON awcms_ssk_duty_order_rounds (tenant_id, created_by);

-- 8. Approval steps: the real steps of one round ----------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_approval_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  round_id uuid NOT NULL,
  -- Copy of the round's duty order, kept equal by the composite key below, so the
  -- policies can reach a step's duty order without reading the rounds table.
  duty_order_id uuid NOT NULL,
  step_no smallint NOT NULL,
  role_key text NOT NULL,
  unit_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'waiting',
  skip_reason text,
  opened_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_approval_steps_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_steps_no_key UNIQUE (round_id, step_no),
  CONSTRAINT awcms_ssk_approval_steps_no_check CHECK (step_no >= 1),
  CONSTRAINT awcms_ssk_approval_steps_role_check
    CHECK (role_key IN ('unit_head', 'secretary', 'admin_head',
                        'finance_verifier', 'final_approver')),
  CONSTRAINT awcms_ssk_approval_steps_state_check
    CHECK (state IN ('waiting', 'open', 'approved', 'returned', 'rejected',
                     'skipped', 'closed')),
  CONSTRAINT awcms_ssk_approval_steps_skip_reason_check
    CHECK (skip_reason IS NULL
           OR skip_reason IN ('no_cost', 'not_subunit', 'same_officer')),
  -- A skip reason exists exactly when the step was skipped.
  CONSTRAINT awcms_ssk_approval_steps_skip_check
    CHECK ((state = 'skipped') = (skip_reason IS NOT NULL)),
  CONSTRAINT awcms_ssk_approval_steps_round_fkey
    FOREIGN KEY (tenant_id, round_id, duty_order_id)
    REFERENCES awcms_ssk_duty_order_rounds (tenant_id, id, duty_order_id),
  CONSTRAINT awcms_ssk_approval_steps_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_steps_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- At most one open step per round.
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_approval_steps_one_open_key
  ON awcms_ssk_approval_steps (round_id) WHERE state = 'open';
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_steps_duty_order_idx
  ON awcms_ssk_approval_steps (tenant_id, duty_order_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_steps_round_idx
  ON awcms_ssk_approval_steps (tenant_id, round_id, duty_order_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_steps_unit_idx
  ON awcms_ssk_approval_steps (tenant_id, unit_id, role_key);
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_steps_created_by_idx
  ON awcms_ssk_approval_steps (tenant_id, created_by);

-- 9. Approval decisions: the decision ledger, append-only -----------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_approval_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  round_id uuid NOT NULL,
  step_id uuid NOT NULL,
  decided_by uuid NOT NULL,
  -- The office used: proof of the capacity in which the decision was made.
  office_holder_id uuid NOT NULL,
  decision text NOT NULL,
  reason text,
  -- Hash of the content the decider looked at; must equal the round's hash.
  content_sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_approval_decisions_tenant_id_key UNIQUE (tenant_id, id),
  -- One decision per step.
  CONSTRAINT awcms_ssk_approval_decisions_step_key UNIQUE (step_id),
  -- SOD-03: one person decides at most once per round.
  CONSTRAINT awcms_ssk_approval_decisions_round_person_key
    UNIQUE (round_id, decided_by),
  CONSTRAINT awcms_ssk_approval_decisions_decision_check
    CHECK (decision IN ('approve', 'return', 'reject')),
  CONSTRAINT awcms_ssk_approval_decisions_reason_check
    CHECK (decision = 'approve' OR char_length(btrim(coalesce(reason, ''))) > 0),
  CONSTRAINT awcms_ssk_approval_decisions_hash_check
    CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  -- The decision is stamped by the decider and nobody else.
  CONSTRAINT awcms_ssk_approval_decisions_actor_check
    CHECK (created_by = decided_by),
  CONSTRAINT awcms_ssk_approval_decisions_round_fkey
    FOREIGN KEY (tenant_id, round_id)
    REFERENCES awcms_ssk_duty_order_rounds (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_decisions_step_fkey
    FOREIGN KEY (tenant_id, step_id)
    REFERENCES awcms_ssk_approval_steps (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_decisions_holder_fkey
    FOREIGN KEY (tenant_id, office_holder_id)
    REFERENCES awcms_ssk_office_holders (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_decisions_decided_by_fkey
    FOREIGN KEY (tenant_id, decided_by)
    REFERENCES awcms_tenant_users (tenant_id, id),
  CONSTRAINT awcms_ssk_approval_decisions_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_approval_decisions_holder_idx
  ON awcms_ssk_approval_decisions (tenant_id, office_holder_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_decisions_decided_by_idx
  ON awcms_ssk_approval_decisions (tenant_id, decided_by);
CREATE INDEX IF NOT EXISTS awcms_ssk_approval_decisions_created_by_idx
  ON awcms_ssk_approval_decisions (tenant_id, created_by);

-- 10. Documents: the issued ST and SPD ------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  duty_order_id uuid NOT NULL,
  round_id uuid NOT NULL,
  document_type text NOT NULL,
  member_id uuid,
  -- FK to awcms_ssk_document_numbers is added by S1/19.
  number_id uuid NOT NULL,
  -- FK to awcms_ssk_document_templates is added by S1/06.
  template_id uuid NOT NULL,
  content_snapshot jsonb NOT NULL,
  content_sha256 text NOT NULL,
  dated_on date NOT NULL,
  issuance_mode text NOT NULL,
  verification_code text,
  status text NOT NULL DEFAULT 'issued',
  revoke_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_documents_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_documents_type_check
    CHECK (document_type IN ('st', 'spd')),
  -- An SPD names the executor it is for.
  CONSTRAINT awcms_ssk_documents_member_check
    CHECK (document_type = 'st' OR member_id IS NOT NULL),
  CONSTRAINT awcms_ssk_documents_mode_check
    CHECK (issuance_mode IN ('paper', 'ssk_sign', 'srikandi')),
  CONSTRAINT awcms_ssk_documents_verification_check
    CHECK (issuance_mode <> 'ssk_sign' OR verification_code IS NOT NULL),
  CONSTRAINT awcms_ssk_documents_status_check
    CHECK (status IN ('issued', 'signed', 'revoked')),
  CONSTRAINT awcms_ssk_documents_revoke_check
    CHECK ((status = 'revoked') = (revoke_reason IS NOT NULL)),
  CONSTRAINT awcms_ssk_documents_hash_check
    CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT awcms_ssk_documents_duty_order_fkey
    FOREIGN KEY (tenant_id, duty_order_id)
    REFERENCES awcms_ssk_duty_orders (tenant_id, id),
  CONSTRAINT awcms_ssk_documents_round_fkey
    FOREIGN KEY (tenant_id, round_id, duty_order_id)
    REFERENCES awcms_ssk_duty_order_rounds (tenant_id, id, duty_order_id),
  CONSTRAINT awcms_ssk_documents_member_fkey
    FOREIGN KEY (tenant_id, member_id)
    REFERENCES awcms_ssk_duty_order_members (tenant_id, id),
  CONSTRAINT awcms_ssk_documents_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

-- One live ST, and one live SPD per executor, per duty order. An ST has no member,
-- so the nullable column is folded to a fixed uuid for the comparison.
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_documents_live_key
  ON awcms_ssk_documents (
    tenant_id, duty_order_id, document_type,
    coalesce(member_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE status <> 'revoked';
CREATE INDEX IF NOT EXISTS awcms_ssk_documents_round_idx
  ON awcms_ssk_documents (tenant_id, round_id, duty_order_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_documents_member_idx
  ON awcms_ssk_documents (tenant_id, member_id) WHERE member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS awcms_ssk_documents_created_by_idx
  ON awcms_ssk_documents (tenant_id, created_by);

-- 11. RLS on, always: ENABLE and FORCE, before any policy exists -----------------
-- With RLS enabled and no policy, every non-owner read and write is refused; the
-- policies of sql/9002 then open exactly what the actor context allows.
ALTER TABLE awcms_ssk_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_units FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_office_holders ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_office_holders FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_agendas ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_agendas FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_agenda_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_agenda_events FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_orders FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_members FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_duty_order_rounds FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_approval_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_approval_steps FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_approval_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_approval_decisions FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_documents FORCE ROW LEVEL SECURITY;

-- 12. Privileges -------------------------------------------------------------------
-- No DELETE and no TRUNCATE for the application role, on any table.
REVOKE DELETE, TRUNCATE ON
  awcms_ssk_units, awcms_ssk_office_holders, awcms_ssk_agendas,
  awcms_ssk_agenda_events, awcms_ssk_duty_orders, awcms_ssk_duty_order_members,
  awcms_ssk_duty_order_rounds, awcms_ssk_approval_steps,
  awcms_ssk_approval_decisions, awcms_ssk_documents
FROM awcms_app;

-- Append-only tables: no UPDATE either.
REVOKE UPDATE ON
  awcms_ssk_agenda_events, awcms_ssk_duty_order_rounds,
  awcms_ssk_approval_decisions
FROM awcms_app;

-- The worker has no SSK job yet.
REVOKE ALL ON
  awcms_ssk_units, awcms_ssk_office_holders, awcms_ssk_agendas,
  awcms_ssk_agenda_events, awcms_ssk_duty_orders, awcms_ssk_duty_order_members,
  awcms_ssk_duty_order_rounds, awcms_ssk_approval_steps,
  awcms_ssk_approval_decisions, awcms_ssk_documents
FROM awcms_worker;
