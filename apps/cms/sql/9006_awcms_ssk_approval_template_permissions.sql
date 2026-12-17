-- `ssk` approval flow and letter template permissions (issue S1/06, ADR-SSK-0002):
-- the six keys that the approval policy and document template operations ENFORCE.
--
-- Same rule as `sql/9000` and `sql/9003`: a permission is seeded only together with
-- the guard that enforces it and the module descriptor entry that declares it,
-- because `access:permissions:enforcement:check` refuses a declared permission
-- nothing enforces and the permission catalogue parity test refuses a seeded one
-- the descriptor does not declare. The descriptions are the `purpose` text of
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
  ('ssk', 'approval_policies', 'read',
   'Membaca alur persetujuan'),
  ('ssk', 'approval_policies', 'configure',
   'Menyusun draf alur'),
  ('ssk', 'approval_policies', 'publish',
   'Menerbitkan versi alur'),
  ('ssk', 'document_templates', 'read',
   'Membaca templat naskah'),
  ('ssk', 'document_templates', 'configure',
   'Menyusun draf templat'),
  ('ssk', 'document_templates', 'publish',
   'Menerbitkan versi templat')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
