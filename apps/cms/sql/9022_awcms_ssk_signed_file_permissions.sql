-- `ssk` signed file permission (issue S1/20, ADR-SSK-0002): the one key that
-- uploading a signed scan ENFORCES.
--
-- Same rule as `sql/9019` and its predecessors: a permission is seeded only together
-- with the guard that enforces it and the module descriptor entry that declares it.
-- The description is the `purpose` text of `docs/ssk/spec/access.yaml`, verbatim;
-- `apps/cms/tests/ssk-permissions.test.ts` fails when this file, the descriptor and
-- the spec disagree. Reading a file needs `ssk.documents.read`, seeded by `sql/9011`.
--
-- Nothing here grants any permission to any role. `awcms_permissions` is a global
-- table (no tenant_id, no RLS). Idempotent via ON CONFLICT. Only tenants created
-- AFTER this migration pick the key up automatically; an existing tenant needs
-- `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'documents', 'update',
   'Mengunggah pindaian bertanda tangan')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
