-- `ssk` signed files (issue S1/20, ADR-SSK-0002; REQ-027, THR-011, THR-012,
-- NFR-07): metadata of the scan of a signed document. The BYTES are never in the
-- database: they live in a private object store behind a port of the application
-- (`application/file-store.ts`), under a random key that names nobody.
--
-- A file is bound to the exact issued version of its document: it carries the content
-- fingerprint of the document it was uploaded for, and the guard of `sql/9024`
-- refuses a file whose fingerprint is not the document's. The same bytes are never
-- accepted twice for one document (the unique key on the SHA-256), which is the
-- replay refusal. A replacement adds a row; the older one is marked superseded.
--
-- `scan_status` starts `pending` for every row and moves once, to `clean` or
-- `rejected`, written by the scanner (S1/21); no request of a user can write it
-- (`sql/9024`). Until it is `clean` the application serves nothing.
CREATE TABLE IF NOT EXISTS awcms_ssk_document_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES awcms_tenants (id),
  document_id uuid NOT NULL,
  -- The content fingerprint of the document at the moment of upload; the document's
  -- content never changes, so this ties the file to one issued version.
  document_content_sha256 text NOT NULL,
  -- Random key in the object store; the content holds names, employee numbers and
  -- signatures, so the key itself names nothing.
  storage_key text NOT NULL,
  file_sha256 text NOT NULL,
  byte_size integer NOT NULL,
  file_kind text NOT NULL DEFAULT 'scan',
  scan_status text NOT NULL DEFAULT 'pending',
  superseded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  CONSTRAINT awcms_ssk_document_files_tenant_id_key UNIQUE (tenant_id, id),
  CONSTRAINT awcms_ssk_document_files_storage_key_key UNIQUE (storage_key),
  -- One upload of the same bytes per document, ever: the replay refusal.
  CONSTRAINT awcms_ssk_document_files_replay_key
    UNIQUE (document_id, file_sha256),
  CONSTRAINT awcms_ssk_document_files_sha_check
    CHECK (file_sha256 ~ '^[0-9a-f]{64}$'
           AND document_content_sha256 ~ '^[0-9a-f]{64}$'),
  -- NFR-07: at most 10 MiB, and never empty.
  CONSTRAINT awcms_ssk_document_files_size_check
    CHECK (byte_size BETWEEN 1 AND 10485760),
  CONSTRAINT awcms_ssk_document_files_kind_check
    CHECK (file_kind IN ('scan', 'unsigned_pdf', 'signed_pdf')),
  CONSTRAINT awcms_ssk_document_files_scan_check
    CHECK (scan_status IN ('pending', 'clean', 'rejected')),
  CONSTRAINT awcms_ssk_document_files_key_check
    CHECK (char_length(storage_key) BETWEEN 8 AND 200
           AND storage_key ~ '^[a-z0-9][a-z0-9/_.-]*$'
           AND position('..' IN storage_key) = 0),
  CONSTRAINT awcms_ssk_document_files_document_fkey
    FOREIGN KEY (tenant_id, document_id)
    REFERENCES awcms_ssk_documents (tenant_id, id),
  CONSTRAINT awcms_ssk_document_files_created_by_fkey
    FOREIGN KEY (tenant_id, created_by)
    REFERENCES awcms_tenant_users (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS awcms_ssk_document_files_document_idx
  ON awcms_ssk_document_files (tenant_id, document_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS awcms_ssk_document_files_created_by_idx
  ON awcms_ssk_document_files (tenant_id, created_by);

ALTER TABLE awcms_ssk_document_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE awcms_ssk_document_files FORCE ROW LEVEL SECURITY;

-- Privileges: the application reads, inserts and marks a file superseded; the guard
-- of `sql/9024` freezes every other column and keeps the scan result away from
-- requests. No DELETE for anyone. The worker has nothing until the scanner (S1/21).
REVOKE ALL ON awcms_ssk_document_files FROM PUBLIC;
REVOKE ALL ON awcms_ssk_document_files FROM awcms_worker;
REVOKE ALL ON awcms_ssk_document_files FROM awcms_app;
GRANT SELECT, INSERT ON awcms_ssk_document_files TO awcms_app;
GRANT UPDATE ON awcms_ssk_document_files TO awcms_app;
