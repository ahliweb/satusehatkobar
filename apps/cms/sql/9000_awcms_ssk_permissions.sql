-- `ssk` permission catalog seed (issue S1/01, ADR-SSK-0002).
--
-- Only the permissions that an operation of the module ENFORCES are seeded, and
-- the module descriptor declares the same set. The platform requires the three
-- registers to agree: `access:permissions:enforcement:check` refuses a declared
-- permission that no guard enforces, and the permission catalogue parity test
-- refuses a seeded permission that the descriptor does not declare. So each slice
-- of `docs/ssk/spec/access.yaml` adds the rows of the operations it builds in its
-- own migration, in the same change that adds the guard. This slice builds the
-- duty order reads, so it seeds `ssk.duty_orders.read` and nothing else.
--
-- The description is the spec's `purpose` text, verbatim.
-- `apps/cms/tests/ssk-permissions.test.ts` fails when this file, the descriptor in
-- `src/modules/ssk/module.ts` and the spec disagree.
--
-- Roles, scopes and step-up requirements of the spec are NOT stored here: the
-- catalog says which actions exist, a tenant role grants them, and the SSK scope
-- resolver (`src/modules/ssk/domain/scope.ts`) decides how far a role reaches.
-- Nothing here grants any permission to any role.
--
-- `awcms_permissions` is a global table (no tenant_id, no RLS). Idempotent via
-- ON CONFLICT (module_key, activity_code, action) DO NOTHING. Only tenants
-- created AFTER this migration pick the keys up automatically; an existing tenant
-- needs `bun run identity-access:permissions:backfill`.
INSERT INTO awcms_permissions (module_key, activity_code, action, description)
VALUES
  ('ssk', 'duty_orders', 'read',
   'Membaca ST dan garis waktunya')
ON CONFLICT (module_key, activity_code, action) DO NOTHING;
