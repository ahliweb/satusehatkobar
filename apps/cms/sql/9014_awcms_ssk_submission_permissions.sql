-- `ssk` submission permissions (issue S1/15, ADR-SSK-0002): the key that the
-- cancellation of a duty order ENFORCES.
--
-- Same rule as `sql/9000`, `sql/9003`, `sql/9006`, `sql/9009` and `sql/9011`: a
-- permission is seeded only together with the guard that enforces it and the module
-- descriptor entry that declares it, because `access:permissions:enforcement:check`
-- refuses a declared permission nothing enforces and the permission catalogue parity
-- test refuses a seeded one the descriptor does not declare. The description is the
-- `purpose` text of `docs/ssk/spec/access.yaml`, verbatim;
-- `apps/cms/tests/ssk-permissions.test.ts` fails when this file, the descriptor and
-- the spec disagree.
--
-- Nothing here grants any permission to any role. `awcms_permissions` is a global
-- table (no tenant_id, no RLS). Idempotent via ON CONFLICT. Only tenants created
-- AFTER this migration pick the key up automatically; an existing tenant needs
-- `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'duty_orders', 'cancel',
   'Membatalkan ST yang belum terbit')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
