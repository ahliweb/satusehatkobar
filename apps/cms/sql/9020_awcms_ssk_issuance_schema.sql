-- `ssk` issuance: the number book, and what a document needs to be issued and
-- revoked (issue S1/19, ADR-SSK-0002). The policies and guards are `sql/9021`; the
-- permissions are `sql/9019`.
--
--   1. `commitment_officer` joins the roles an office holder can have (OD-04: the
--      signer of a travel order, who is not a step of any approval flow).
--   2. `awcms_ssk_number_sequences`: one counter per tenant, unit, document type
--      and year (REQ-023, ALG-004). `last_value` only goes up.
--   3. `awcms_ssk_document_numbers`: every number that was ever used, void ones
--      included (REQ-024). Never deleted; an `issued` number can only become `void`.
--   4. Columns of `awcms_ssk_documents`: who revoked a document and when, and the
--      foreign key to the number it carries (added here, as `sql/9001` announced).
--
-- No DELETE and no TRUNCATE for the application role; the worker has no SSK job.

-- 1. The role of the signer of a travel order ------------------------------------------
ALTER TABLE awcms_ssk_office_holders
  DROP CONSTRAINT IF EXISTS awcms_ssk_office_holders_role_check;
ALTER TABLE awcms_ssk_office_holders
  ADD CONSTRAINT awcms_ssk_office_holders_role_check
  CHECK (role_key IN ('unit_head', 'secretary', 'admin_head',
                      'finance_verifier', 'final_approver',
                      'commitment_officer'));

-- 2. Number sequences ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_number_sequences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  unit_id uuid NOT NULL,
  document_type text NOT NULL,
  -- The Jakarta year of the moment of issue (ALG-004).
  year smallint NOT NULL,
  last_value integer NOT NULL,
  -- The number pattern, with `{seq}`, `{unit}` and `{year}`. The official pattern and
  -- classification code wait for OD-03; a sequence made before then carries the
  -- default sample pattern, which starts with `CONTOH/` so no one mistakes it for an
  -- official number.
  pattern text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_number_sequences_tenant_id_key UNIQUE (tenant_id, id),
  -- The target of the composite key of a number, which carries a copy of the unit
  -- for the policies.
  CONSTRAINT awcms_ssk_number_sequences_with_unit_key
    UNIQUE (tenant_id, id, unit_id),
  CONSTRAINT awcms_ssk_number_sequences_series_key
    UNIQUE (tenant_id, unit_id, document_type, year),
  CONSTRAINT awcms_ssk_number_sequences_type_check
    CHECK (document_type IN ('st', 'spd')),
  CONSTRAINT awcms_ssk_number_sequences_year_check
    CHECK (year BETWEEN 2000 AND 2999),
  CONSTRAINT awcms_ssk_number_sequences_value_check CHECK (last_value >= 1),
  CONSTRAINT awcms_ssk_number_sequences_pattern_check
    CHECK (char_length(pattern) <= 120
           AND position('{seq}' IN pattern) > 0
           AND position('{year}' IN pattern) > 0),
  CONSTRAINT awcms_ssk_number_sequences_unit_fkey
    FOREIGN KEY (tenant_id, unit_id)
    REFERENCES awcms_ssk_units (tenant_id, id),
  CONSTRAINT awcms_ssk_number_sequences_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_number_sequences_created_by_idx
  ON awcms_ssk_number_sequences (tenant_id, created_by);

-- 3. The number book ----------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS awcms_ssk_document_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  sequence_id uuid NOT NULL,
  -- Copy of the sequence's unit, kept equal by the composite key below, so the
  -- policies reach the unit without reading the sequences table.
  unit_id uuid NOT NULL,
  value integer NOT NULL,
  formatted text NOT NULL,
  status text NOT NULL DEFAULT 'issued',
  void_reason text,
  voided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_document_numbers_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_document_numbers_value_key UNIQUE (sequence_id, value),
  CONSTRAINT awcms_ssk_document_numbers_formatted_key
    UNIQUE (tenant_id, formatted),
  CONSTRAINT awcms_ssk_document_numbers_value_check CHECK (value >= 1),
  CONSTRAINT awcms_ssk_document_numbers_formatted_check
    CHECK (char_length(formatted) BETWEEN 1 AND 200),
  CONSTRAINT awcms_ssk_document_numbers_status_check
    CHECK (status IN ('issued', 'void')),
  -- A void number says why and when, an issued one says neither.
  CONSTRAINT awcms_ssk_document_numbers_void_check
    CHECK (
      (status = 'void') = (void_reason IS NOT NULL)
      AND (void_reason IS NULL) = (voided_at IS NULL)
      AND (void_reason IS NULL
           OR char_length(btrim(void_reason)) BETWEEN 10 AND 1000)
    ),
  CONSTRAINT awcms_ssk_document_numbers_sequence_fkey
    FOREIGN KEY (tenant_id, sequence_id, unit_id)
    REFERENCES awcms_ssk_number_sequences (tenant_id, id, unit_id),
  CONSTRAINT awcms_ssk_document_numbers_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_document_numbers_book_idx
  ON awcms_ssk_document_numbers (tenant_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS awcms_ssk_document_numbers_unit_idx
  ON awcms_ssk_document_numbers (tenant_id, unit_id);
CREATE INDEX IF NOT EXISTS awcms_ssk_document_numbers_created_by_idx
  ON awcms_ssk_document_numbers (tenant_id, created_by);

ALTER TABLE awcms_ssk_number_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_number_sequences FORCE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_document_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_document_numbers FORCE ROW LEVEL SECURITY;

-- 4. Columns and keys of the documents -----------------------------------------------------
-- Who revoked a document and when; set together with the status and never again.
ALTER TABLE awcms_ssk_documents
  ADD COLUMN IF NOT EXISTS revoked_by uuid,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE awcms_ssk_documents
  ADD CONSTRAINT awcms_ssk_documents_revoke_stamp_check
  CHECK (
    (status = 'revoked') = (revoked_at IS NOT NULL)
    AND (revoked_at IS NULL) = (revoked_by IS NULL)
    AND (revoke_reason IS NULL
         OR char_length(btrim(revoke_reason)) BETWEEN 10 AND 1000)
  );
ALTER TABLE awcms_ssk_documents
  ADD CONSTRAINT awcms_ssk_documents_revoked_by_fkey
  FOREIGN KEY (tenant_id, revoked_by)
  REFERENCES awcms_tenant_users (tenant_id, id);
CREATE INDEX IF NOT EXISTS awcms_ssk_documents_revoked_by_idx
  ON awcms_ssk_documents (tenant_id, revoked_by) WHERE revoked_by IS NOT NULL;

-- A travel order is on paper (OD-18, decision of 17 December 2026).
ALTER TABLE awcms_ssk_documents
  ADD CONSTRAINT awcms_ssk_documents_spd_paper_check
  CHECK (document_type <> 'spd' OR issuance_mode = 'paper');

-- The number a document carries: one document per number.
ALTER TABLE awcms_ssk_documents
  ADD CONSTRAINT awcms_ssk_documents_number_fkey
  FOREIGN KEY (tenant_id, number_id)
  REFERENCES awcms_ssk_document_numbers (tenant_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS awcms_ssk_documents_number_key
  ON awcms_ssk_documents (tenant_id, number_id);

-- 5. Privileges ----------------------------------------------------------------------------
-- The sequence is written through its counter only; the number through its status
-- only. The pattern and every identity column are fixed once written.
REVOKE ALL ON awcms_ssk_number_sequences FROM PUBLIC;
REVOKE ALL ON awcms_ssk_number_sequences FROM awcms_worker;
REVOKE ALL ON awcms_ssk_number_sequences FROM awcms_app;
GRANT SELECT, INSERT ON awcms_ssk_number_sequences TO awcms_app;
-- Table-level UPDATE, as the other SSK tables hold it: the guard triggers of
-- `sql/9021` freeze every column but the counter (+1 only).
GRANT UPDATE ON awcms_ssk_number_sequences TO awcms_app;

REVOKE ALL ON awcms_ssk_document_numbers FROM PUBLIC;
REVOKE ALL ON awcms_ssk_document_numbers FROM awcms_worker;
REVOKE ALL ON awcms_ssk_document_numbers FROM awcms_app;
GRANT SELECT, INSERT ON awcms_ssk_document_numbers TO awcms_app;
-- Table-level UPDATE: the guard trigger of `sql/9021` allows only issued -> void
-- with the reason of the revoked document.
GRANT UPDATE ON awcms_ssk_document_numbers TO awcms_app;
