🇬🇧 English (source) · 🇮🇩 [Bahasa Indonesia](README.id.md)

# `ssk`

The module of **Satu Sehat Kobar**, a derived product that plans activities and issues approved duty letters (ST) in a district health office. Requirements, data model and access matrix are in [the SSK specification](../../../../../docs/ssk/spec/) at the repository root; this file is the map of the code. The module is `experimental`. Its one admin screen so far, `/admin/ssk-units` (units, office holders and work areas, slice S1/02), is built against the contract mock and does not read the server yet.

Slice S1/01 built the frame: the module, ten tables, the permission catalog, the two authorization layers and three read routes. Everything else (creating, approving, numbering, documents) arrives in the later slices of the S1 slice plan in [the SSK documents](../../../../../docs/ssk/README.md).

## What exists

- **Tables** (`sql/9001`): `awcms_ssk_units`, `_office_holders`, `_agendas`, `_agenda_events`, `_duty_orders`, `_duty_order_members`, `_duty_order_rounds`, `_approval_steps`, `_approval_decisions`, `_documents`. Every table has `ENABLE` and `FORCE ROW LEVEL SECURITY`, composite tenant foreign keys, and no `DELETE` for the application role.
- **Permissions** (`sql/9000`): only `ssk.duty_orders.read`, the one key a guard enforces so far (`SSK_ENFORCED_PERMISSION_KEYS` in `domain/ssk-permissions.ts`). The platform needs the seed, the module descriptor and the guards to agree (`access:permissions:enforcement:check` refuses a declared permission nothing enforces, and the permission catalogue parity test refuses a seeded one the descriptor does not declare), so each later slice seeds the keys of the operations it builds, in its own migration. All 62 keys of [the access matrix](../../../../../docs/ssk/spec/access.yaml) are already in `domain/ssk-permissions.ts`, which the scope resolver reads. `tests/ssk-permissions.test.ts` holds the spec, the TypeScript constant, the seed and the descriptor together.
- **Routes**: `GET /api/v1/ssk/duty-orders`, `GET .../{dutyOrderId}` and `GET .../{dutyOrderId}/timeline`, contract in `openapi/modules/ssk.openapi.yaml`.

## Two-layer authorization

A hidden button protects nothing, and so does an API check alone. Both layers decide the same question: which duty orders may this actor read?

1. **The API layer.** `enterSskActorContext` (`application/ssk-actor-context.ts`) reads the actor's roles (tenant roles named `ssk_<role id>`), resolves the scope each role grants for the permission (`domain/scope.ts`: `all`, `unit` with descendants of the same institution, `own`, `step`, `duty_order`), and builds the visibility. `scopePredicate` in `application/duty-order-directory.ts` narrows every query to it. An out-of-scope id answers `404`, byte-identical to a missing id, and writes an `ssk.duty_order.read_denied` audit row that holds identifiers and codes only (`domain/ssk-audit.ts` refuses anything else).
2. **The database layer.** The same function writes transaction-local settings (`ssk.actor_id`, `ssk.scope_all`, `ssk.scope_units`, `ssk.scope_own`, `ssk.scope_duty_orders`) with `set_config(..., true)`. The policies of `sql/9002` read them through three `STABLE` helper functions. With no actor, every table returns zero rows (fail closed). A probe phase finds the duty orders the actor is a member of or holds a step for before the scope settings are written, using explicit actor predicates so it does not depend on RLS to narrow itself.

`tests/integration/ssk-rls.integration.test.ts` proves, under the runtime role with `FORCE ROW LEVEL SECURITY`, that the API predicate and the policy return the same rows for every actor. `tests/integration/ssk-api.integration.test.ts` drives the real handlers; it runs against a superuser connection, so there the API layer is what filters.

## Guards in the database

Triggers (`SECURITY INVOKER`, pinned `search_path`) enforce what no policy can: agenda events, rounds and decisions are append-only; a duty order's identity columns never change; a decision needs the right open step, the round's content hash, and the decider's own live appointment, and must not violate the separation of duties SOD-01 (not the creator), SOD-02 (not an executor) or SOD-03 (one decision per round, a unique key); a document's content never changes and its creator cannot be a decider of that order (SOD-04).

## Not built yet

Writes of any kind; approval flows; numbering and templates (`policy_id`, `number_id` and `template_id` are plain uuids until S1/06 and S1/19 add their foreign keys); the non-overlap rule of office holders (S1/03); the other screens (the one that exists is `/admin/ssk-units`, which reaches the mock until slice S1/04 joins it to the routes); the retention schedule (OD-09: the ten tables are argued in `BOUNDED_BY_DESIGN` and nothing purges them); MFA enrolment (OD-11, `requiresMfaEnrolment` is not set). The detail answers `members` and `destinations` as empty lists and `holderName` as `null`, with generic role labels, until the slices that own that data land.

## Divergences from upstream

Every edit this module needed in a file that `ahliweb/awcms` owns is listed in the pull request that introduced it, for the owner to record in `AGENTS.md` (Part II, "Known local divergences").
