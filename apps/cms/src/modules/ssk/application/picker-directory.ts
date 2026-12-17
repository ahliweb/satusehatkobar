/**
 * The two lookups behind the pickers of the units screen (S1/03, gap (a) of the
 * brief). No platform endpoint serves them with an SSK permission: the platform's
 * offices list needs a tenant administration permission and its users list needs
 * the user administration one, and an SSK role holds only `ssk.*` permissions.
 *
 *   - offices a unit can still be registered on, inside the caller's write scope
 *     (`ssk.units.manage`), so the screen offers only what the create call accepts;
 *   - accounts an office holder can be appointed from (also `ssk.units.manage`, since
 *     `ssk.office_holders.assign` demands a step-up a typeahead cannot carry):
 *     the name and the account id only, never an e-mail, an employee number or any
 *     other identifier.
 *
 * Both are typeahead lookups: a bounded page ordered by name, no cursor.
 */
import type { SskActorContext } from "./ssk-actor-context";
import { likePattern } from "./master-data-support";

export type OfficeCandidate = {
  officeId: string;
  code: string;
  name: string;
  parentUnitId: string | null;
  parentUnitName: string | null;
};

export type AccountCandidate = {
  tenantUserId: string;
  name: string;
};

type OfficeRow = {
  id: string;
  office_code: string;
  office_name: string;
  parent_unit_id: string | null;
  parent_name: string | null;
};

/** Active offices with no unit yet, under an office the actor can write units under. */
export async function searchOfficeCandidates(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: { search: string | null; limit: number }
): Promise<OfficeCandidate[]> {
  const searchLike = filters.search ? likePattern(filters.search) : null;
  const reachable = ctx.settings.scopeUnitOffices
    .split(",")
    .filter((id) => id.length > 0);

  // A root office (no parent) only ever takes a top unit, which needs the
  // all-units scope; any other office needs its parent in the reachable set.
  const rows = (await tx`
    SELECT o.id, o.office_code, o.office_name,
           pu.id AS parent_unit_id, po.office_name AS parent_name
    FROM awcms_offices o
    LEFT JOIN awcms_offices po
      ON po.tenant_id = o.tenant_id AND po.id = o.parent_office_id
    LEFT JOIN awcms_ssk_units pu
      ON pu.tenant_id = o.tenant_id AND pu.office_id = o.parent_office_id
    WHERE o.tenant_id = ${ctx.tenantId}
      AND o.deleted_at IS NULL
      AND o.status = 'active'
      AND NOT EXISTS (
        SELECT 1 FROM awcms_ssk_units existing
        WHERE existing.tenant_id = o.tenant_id AND existing.office_id = o.id
      )
      AND (
        ${ctx.settings.scopeAll}::boolean
        OR (o.parent_office_id IS NOT NULL
            AND o.parent_office_id = ANY (${reachable}::uuid[]))
      )
      AND (${searchLike}::text IS NULL
           OR o.office_name ILIKE ${searchLike}::text ESCAPE '\\'
           OR o.office_code ILIKE ${searchLike}::text ESCAPE '\\')
    ORDER BY o.office_name ASC, o.id ASC
    LIMIT ${filters.limit}
  `) as OfficeRow[];

  return rows.map((row) => ({
    officeId: row.id,
    code: row.office_code,
    name: row.office_name,
    parentUnitId: row.parent_unit_id,
    parentUnitName: row.parent_name
  }));
}

type AccountRow = { id: string; display_name: string };

/** Active accounts whose name contains the search term (two characters or more). */
export async function searchAccountCandidates(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: { search: string; limit: number }
): Promise<AccountCandidate[]> {
  const searchLike = likePattern(filters.search);

  const rows = (await tx`
    SELECT tu.id, p.display_name
    FROM awcms_tenant_users tu
    JOIN awcms_identities i
      ON i.tenant_id = tu.tenant_id AND i.id = tu.identity_id
    JOIN awcms_profiles p
      ON p.tenant_id = i.tenant_id AND p.id = i.profile_id
    WHERE tu.tenant_id = ${ctx.tenantId}
      AND tu.status = 'active'
      AND tu.principal_kind = 'user'
      AND p.deleted_at IS NULL
      AND p.display_name ILIKE ${searchLike}::text ESCAPE '\\'
    ORDER BY p.display_name ASC, tu.id ASC
    LIMIT ${filters.limit}
  `) as AccountRow[];

  return rows.map((row) => ({ tenantUserId: row.id, name: row.display_name }));
}
