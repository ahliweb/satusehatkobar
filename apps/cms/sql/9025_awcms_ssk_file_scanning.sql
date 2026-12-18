-- `ssk` file scanning: the scanner's seat in the database (issue S1/21, ADR-SSK-0002).
-- Builds on `sql/9023` and `sql/9024` (issue S1/20).
--
-- THR-011: a signed scan is not served before it is checked, and a document is not
-- `signed` before a clean file exists. What this file makes the DATABASE decide:
--
--   1. The result of a scan is evidence: when it was written (`scanned_at`) and a short
--      code for the reason (`scan_reason`, such as `script` or `object_missing`). They are
--      written together with `scan_status`, once, and never again.
--   2. The scanner is the role `awcms_worker` (a background job; no acting user in the
--      session). It reads the files and documents of a tenant and may write exactly
--      the four result columns of a file and the `status` column of a document. It
--      cannot insert, delete, or change any other column. The restrictive scope
--      policies, which need an acting user, are limited to the role of requests
--      (`awcms_app`), so the worker sees a tenant's rows under tenant isolation only.
--   3. A document goes `issued` to `signed` only by that seat, and only while a clean
--      live file bound to the exact issued content exists (`[NO_CLEAN_FILE]`); a
--      request cannot sign (`[SIGN_RESERVED]`).
--   4. A clean file is superseded only while another clean live file exists
--      (`[NO_REPLACEMENT]`), so a document never loses its file by a scanner mistake.
--
-- Nothing here chooses a scanner product (OD-26): the application keeps a port and an
-- adapter that fails closed, and until the owner decides, no file turns clean.

-- 1. The evidence of a scan --------------------------------------------------------------
ALTER TABLE awcms_ssk_document_files ADD COLUMN IF NOT EXISTS scanned_at timestamptz;
ALTER TABLE awcms_ssk_document_files ADD COLUMN IF NOT EXISTS scan_reason text;

UPDATE awcms_ssk_document_files
SET scanned_at = created_at
WHERE scan_status <> 'pending' AND scanned_at IS NULL;

ALTER TABLE awcms_ssk_document_files
  ADD CONSTRAINT awcms_ssk_document_files_scanned_check
    CHECK ((scan_status = 'pending') = (scanned_at IS NULL)),
  ADD CONSTRAINT awcms_ssk_document_files_reason_check
    CHECK (
      scan_reason IS NULL
      OR (scanned_at IS NOT NULL AND scan_reason ~ '^[a-z][a-z0-9_]{0,63}$')
    );

-- 2. The worker reads under tenant isolation; requests keep the scope policies ------------
DROP POLICY IF EXISTS awcms_ssk_document_files_scope ON awcms_ssk_document_files;
CREATE POLICY awcms_ssk_document_files_scope
  ON awcms_ssk_document_files
  AS RESTRICTIVE FOR ALL TO awcms_app
  USING (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_documents d
      WHERE d.tenant_id = awcms_ssk_document_files.tenant_id
        AND d.id = awcms_ssk_document_files.document_id
    )
  )
  WITH CHECK (
    (SELECT awcms_ssk_ctx_actor()) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM awcms_ssk_documents d
      WHERE d.tenant_id = awcms_ssk_document_files.tenant_id
        AND d.id = awcms_ssk_document_files.document_id
    )
  );

DROP POLICY IF EXISTS awcms_ssk_documents_scope ON awcms_ssk_documents;
CREATE POLICY awcms_ssk_documents_scope ON awcms_ssk_documents
  AS RESTRICTIVE FOR ALL TO awcms_app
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

-- 3. The scanner's privileges -------------------------------------------------------------
GRANT SELECT ON awcms_ssk_document_files TO awcms_worker;
GRANT SELECT ON awcms_ssk_documents TO awcms_worker;
GRANT UPDATE (scan_status, scanned_at, scan_reason, superseded_at)
  ON awcms_ssk_document_files TO awcms_worker;
GRANT UPDATE (status) ON awcms_ssk_documents TO awcms_worker;

-- 4. Guards -------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION awcms_ssk_guard_file_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
BEGIN
  IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id
     OR NEW.document_id <> OLD.document_id
     OR NEW.document_content_sha256 <> OLD.document_content_sha256
     OR NEW.storage_key <> OLD.storage_key
     OR NEW.file_sha256 <> OLD.file_sha256
     OR NEW.byte_size <> OLD.byte_size
     OR NEW.file_kind <> OLD.file_kind
     OR NEW.created_by <> OLD.created_by
     OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'awcms_ssk: [FILE_FROZEN] a stored file is never changed'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.scan_status <> OLD.scan_status THEN
    IF v_actor IS NOT NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [SCAN_RESERVED] the scan result is written by the scanner, not by a request'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.scan_status <> 'pending' THEN
      RAISE EXCEPTION 'awcms_ssk: [FILE_FROZEN] a scan result is written once'
        USING ERRCODE = '55000';
    END IF;
  ELSIF (NEW.scanned_at, NEW.scan_reason)
        IS DISTINCT FROM (OLD.scanned_at, OLD.scan_reason) THEN
    RAISE EXCEPTION 'awcms_ssk: [FILE_FROZEN] the evidence of a scan is written with its result, once'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.superseded_at IS DISTINCT FROM OLD.superseded_at THEN
    IF OLD.superseded_at IS NOT NULL OR NEW.superseded_at IS NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [FILE_FROZEN] a file is superseded once and never restored'
        USING ERRCODE = '55000';
    END IF;

    IF OLD.scan_status = 'clean' THEN
      IF v_actor IS NOT NULL THEN
        RAISE EXCEPTION 'awcms_ssk: [CLEAN_FILE_LIVE] a clean file is superseded by the scanner when its replacement is clean'
          USING ERRCODE = '42501';
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM awcms_ssk_document_files f
        WHERE f.tenant_id = NEW.tenant_id AND f.document_id = NEW.document_id
          AND f.id <> NEW.id AND f.scan_status = 'clean' AND f.superseded_at IS NULL
      ) THEN
        RAISE EXCEPTION 'awcms_ssk: [NO_REPLACEMENT] a clean file is superseded only while another clean file is live'
          USING ERRCODE = '55000';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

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

  -- `issued` to `signed` is the scanner's edge (S1/21): it is written by a session with
  -- no acting user, never by a request, and only while a clean, live file bound to the
  -- exact issued content exists (THR-011). The only other edge is revocation.
  IF OLD.status = 'issued' AND NEW.status = 'signed' THEN
    IF v_actor IS NOT NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [SIGN_RESERVED] a document becomes signed when its scan is clean, not by a request'
        USING ERRCODE = '42501';
    END IF;

    IF (NEW.revoke_reason, NEW.revoked_by, NEW.revoked_at) IS DISTINCT FROM
       (OLD.revoke_reason, OLD.revoked_by, OLD.revoked_at) THEN
      RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] signing a document touches nothing else'
        USING ERRCODE = '55000';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM awcms_ssk_document_files f
      WHERE f.tenant_id = NEW.tenant_id AND f.document_id = NEW.id
        AND f.scan_status = 'clean' AND f.superseded_at IS NULL
        AND f.document_content_sha256 = NEW.content_sha256
    ) THEN
      RAISE EXCEPTION 'awcms_ssk: [NO_CLEAN_FILE] a document is signed only with a clean file bound to its content'
        USING ERRCODE = '55000';
    END IF;

    RETURN NEW;
  END IF;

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
