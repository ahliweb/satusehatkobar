-- `ssk` signed files: policies and guards (issue S1/20, ADR-SSK-0002). The table is
-- `sql/9023`; the permission is `sql/9022`.
--
-- What this file makes the DATABASE decide, for every role that can reach the table:
--
--   1. A file is visible and writable only through the document it belongs to: the
--      subquery on `awcms_ssk_documents` runs under that table's own policy, so a
--      file is as visible as its document, which is as visible as its duty order.
--   2. A file is written for a live document (`issued` or `signed`) and only for the
--      exact content that was issued (`[CONTENT_MISMATCH]`), by the person who
--      uploads it (`[NOT_ACTOR]`), as a `scan`, `pending` and not superseded
--      (`[SCAN_RESERVED]`, `[KIND_RESERVED]`).
--   3. A written file never changes except in two columns. `superseded_at` goes from
--      empty to a time once, and a user request may not supersede a clean file (the
--      scanner does, when the replacement turns clean). `scan_status` goes from
--      `pending` to `clean` or `rejected` once, and only with no acting user: the
--      scanner of S1/21, a migration or the owner. A request of a user can write
--      neither (`[SCAN_RESERVED]`, THR-011).
--
-- Tags in the messages are read by the application, as in `sql/9021`. A write with no
-- acting user is not bound by the actor checks, as before; the runtime role can reach
-- no row without one.

CREATE POLICY awcms_ssk_document_files_tenant_isolation
  ON awcms_ssk_document_files
  USING (tenant_id = current_setting('app.current_tenant_id')::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id')::uuid);

CREATE POLICY awcms_ssk_document_files_scope
  ON awcms_ssk_document_files
  AS RESTRICTIVE FOR ALL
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

CREATE OR REPLACE FUNCTION awcms_ssk_guard_file_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_actor uuid := awcms_ssk_ctx_actor();
  v_status text;
  v_content text;
BEGIN
  SELECT d.status, d.content_sha256
    INTO v_status, v_content
    FROM awcms_ssk_documents d
   WHERE d.tenant_id = NEW.tenant_id AND d.id = NEW.document_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'awcms_ssk: [DOCUMENT_NOT_FOUND] a file belongs to a document the writer can read'
      USING ERRCODE = '23503';
  END IF;

  IF v_status NOT IN ('issued', 'signed') THEN
    RAISE EXCEPTION 'awcms_ssk: [STATE_CONFLICT] a file is added to an issued or signed document only'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.document_content_sha256 <> v_content THEN
    RAISE EXCEPTION 'awcms_ssk: [CONTENT_MISMATCH] a file is bound to the exact content that was issued'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.scan_status <> 'pending' OR NEW.superseded_at IS NOT NULL THEN
    RAISE EXCEPTION 'awcms_ssk: [SCAN_RESERVED] a new file is pending, whatever the writer says'
      USING ERRCODE = '42501';
  END IF;

  IF v_actor IS NOT NULL THEN
    IF NEW.created_by <> v_actor THEN
      RAISE EXCEPTION 'awcms_ssk: [NOT_ACTOR] a file is written by the person who uploads it'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.file_kind <> 'scan' THEN
      RAISE EXCEPTION 'awcms_ssk: [KIND_RESERVED] only a scan is uploaded here'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_document_files_insert_guard
  BEFORE INSERT ON awcms_ssk_document_files
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_file_insert();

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
  END IF;

  IF NEW.superseded_at IS DISTINCT FROM OLD.superseded_at THEN
    IF OLD.superseded_at IS NOT NULL OR NEW.superseded_at IS NULL THEN
      RAISE EXCEPTION 'awcms_ssk: [FILE_FROZEN] a file is superseded once and never restored'
        USING ERRCODE = '55000';
    END IF;

    IF v_actor IS NOT NULL AND OLD.scan_status = 'clean' THEN
      RAISE EXCEPTION 'awcms_ssk: [CLEAN_FILE_LIVE] a clean file is superseded by the scanner when its replacement is clean'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER awcms_ssk_document_files_update_guard
  BEFORE UPDATE ON awcms_ssk_document_files
  FOR EACH ROW EXECUTE FUNCTION awcms_ssk_guard_file_update();
