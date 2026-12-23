-- `ssk` shared budget code permissions (issue #260, ADR-SSK-0002): the two keys that
-- the shared list of funding sources and account codes (REQ-079) ENFORCES.
--
-- Same rule as `sql/9022` and its predecessors: a permission is seeded only together
-- with the guard that enforces it and the module descriptor entry that declares it.
-- The descriptions are the `purpose` texts of `docs/ssk/spec/access.yaml`, verbatim;
-- `apps/cms/tests/ssk-permissions.test.ts` fails when this file, the descriptor and
-- the spec disagree.
--
-- Nothing here grants any permission to any role. `awcms_permissions` is a global
-- table (no tenant_id, no RLS). Idempotent via ON CONFLICT. Only tenants created
-- AFTER this migration pick the keys up automatically; an existing tenant needs
-- `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'budget_codes', 'read',
   'Membaca daftar bersama sumber dana dan kode rekening'),
  ('ssk', 'budget_codes', 'manage',
   'Mengisi daftar sumber dana dan kode rekening (hanya lembaga dinas)')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
