-- `ssk` master data permissions (issue S1/03, ADR-SSK-0002): the five keys that
-- the unit, office holder and work area operations ENFORCE.
--
-- Same rule as `sql/9000`: a permission is seeded only together with the guard
-- that enforces it and the module descriptor entry that declares it, because
-- `access:permissions:enforcement:check` refuses a declared permission nothing
-- enforces and the permission catalogue parity test refuses a seeded one the
-- descriptor does not declare. The descriptions are the `purpose` text of
-- `docs/ssk/spec/access.yaml`, verbatim; `apps/cms/tests/ssk-permissions.test.ts`
-- fails when this file, the descriptor and the spec disagree.
--
-- Nothing here grants any permission to any role or creates a role. Roles, scopes
-- and the step-up requirement of the spec are not stored in the catalog: a tenant
-- role named `ssk_<role id>` grants the keys, and the SSK scope resolver decides
-- the reach (`src/modules/ssk/domain/scope.ts`).
--
-- `awcms_permissions` is a global table (no tenant_id, no RLS). Idempotent via
-- ON CONFLICT (module_key, activity_code, action) DO NOTHING. Only tenants
-- created AFTER this migration pick the keys up automatically; an existing tenant
-- needs `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'units', 'read',
   'Membaca unit dan mencari pegawai'),
  ('ssk', 'units', 'manage',
   'Mengelola unit dan jabatan pegawai'),
  ('ssk', 'office_holders', 'read',
   'Membaca register pejabat'),
  ('ssk', 'office_holders', 'assign',
   'Menetapkan pejabat'),
  ('ssk', 'office_holders', 'revoke',
   'Mengakhiri masa jabatan')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
