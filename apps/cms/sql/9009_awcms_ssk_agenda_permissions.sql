-- `ssk` agenda permissions (issue S1/09, ADR-SSK-0002): the five keys that the
-- agenda operations ENFORCE.
--
-- Same rule as `sql/9000`, `sql/9003` and `sql/9006`: a permission is seeded only
-- together with the guard that enforces it and the module descriptor entry that
-- declares it, because `access:permissions:enforcement:check` refuses a declared
-- permission nothing enforces and the permission catalogue parity test refuses a
-- seeded one the descriptor does not declare. The descriptions are the `purpose`
-- text of `docs/ssk/spec/access.yaml`, verbatim; `apps/cms/tests/ssk-permissions.test.ts`
-- fails when this file, the descriptor and the spec disagree.
--
-- Nothing here grants any permission to any role or creates a role. Roles, scopes
-- and the separation of duties of the spec (SOD-07: the creator of an agenda does
-- not confirm it) are not stored in the catalog: a tenant role named
-- `ssk_<role id>` grants the keys, and the SSK scope resolver decides the reach
-- (`src/modules/ssk/domain/scope.ts`).
--
-- `awcms_permissions` is a global table (no tenant_id, no RLS). Idempotent via
-- ON CONFLICT (module_key, activity_code, action) DO NOTHING. Only tenants
-- created AFTER this migration pick the keys up automatically; an existing tenant
-- needs `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'agendas', 'read',
   'Membaca agenda'),
  ('ssk', 'agendas', 'create',
   'Membuat agenda'),
  ('ssk', 'agendas', 'update',
   'Mengubah draf agenda'),
  ('ssk', 'agendas', 'approve',
   'Mengonfirmasi atau mengembalikan agenda'),
  ('ssk', 'agendas', 'cancel',
   'Membatalkan agenda')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
