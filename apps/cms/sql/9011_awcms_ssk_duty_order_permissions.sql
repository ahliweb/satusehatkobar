-- `ssk` duty order draft permissions (issue S1/12, ADR-SSK-0002): the six keys that
-- the operations on a draft duty order ENFORCE.
--
-- Same rule as `sql/9000`, `sql/9003`, `sql/9006` and `sql/9009`: a permission is
-- seeded only together with the guard that enforces it and the module descriptor
-- entry that declares it, because `access:permissions:enforcement:check` refuses a
-- declared permission nothing enforces and the permission catalogue parity test
-- refuses a seeded one the descriptor does not declare. The descriptions are the
-- `purpose` text of `docs/ssk/spec/access.yaml`, verbatim;
-- `apps/cms/tests/ssk-permissions.test.ts` fails when this file, the descriptor and
-- the spec disagree.
--
-- Nothing here grants any permission to any role or creates a role. Roles, scopes
-- and the separation of duties of the spec are not stored in the catalog: a tenant
-- role named `ssk_<role id>` grants the keys, and the SSK scope resolver decides the
-- reach (`src/modules/ssk/domain/scope.ts`). Which roles may read the cost lines
-- (`ssk.duty_costs.read`, never the letter office) is the grant matrix of the spec.
--
-- `awcms_permissions` is a global table (no tenant_id, no RLS). Idempotent via
-- ON CONFLICT (module_key, activity_code, action) DO NOTHING. Only tenants
-- created AFTER this migration pick the keys up automatically; an existing tenant
-- needs `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'duty_orders', 'create',
   'Membuat draf ST'),
  ('ssk', 'duty_orders', 'update',
   'Mengubah draf ST'),
  ('ssk', 'duty_costs', 'read',
   'Membaca rincian biaya'),
  ('ssk', 'duty_costs', 'update',
   'Mengubah rincian biaya pada draf'),
  ('ssk', 'duty_submissions', 'create',
   'Mengajukan dan mengajukan ulang ST'),
  ('ssk', 'documents', 'read',
   'Membaca, mencetak, dan mengunduh dokumen')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
