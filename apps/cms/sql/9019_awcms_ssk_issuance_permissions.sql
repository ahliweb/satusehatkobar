-- `ssk` issuance permissions (issue S1/19, ADR-SSK-0002): the two keys that issuing
-- and revoking a document ENFORCE.
--
-- Same rule as `sql/9000`, `sql/9003`, `sql/9006`, `sql/9009`, `sql/9011`,
-- `sql/9014` and `sql/9017`: a permission is seeded only together with the guard
-- that enforces it and the module descriptor entry that declares it, because
-- `access:permissions:enforcement:check` refuses a declared permission nothing
-- enforces and the permission catalogue parity test refuses a seeded one the
-- descriptor does not declare. The descriptions are the `purpose` texts of
-- `docs/ssk/spec/access.yaml`, verbatim; `apps/cms/tests/ssk-permissions.test.ts`
-- fails when this file, the descriptor and the spec disagree.
--
-- `ssk.documents.update` (the upload of a signed file) is seeded by S1/20, with its
-- guard.
--
-- Nothing here grants any permission to any role. `awcms_permissions` is a global
-- table (no tenant_id, no RLS). Idempotent via ON CONFLICT. Only tenants created
-- AFTER this migration pick the keys up automatically; an existing tenant needs
-- `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'documents', 'publish',
   'Menerbitkan dokumen dan memakai nomor'),
  ('ssk', 'documents', 'revoke',
   'Mencabut dokumen terbit')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
