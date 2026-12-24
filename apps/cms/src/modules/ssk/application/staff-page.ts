/**
 * One page of the employees who work today in a unit of the caller's scope, by name.
 * The executor picker (REQ-007) and the list of positions (REQ-078) both start from it.
 *
 * The units come from the actor context, which has read them already, and not from a join
 * (issue #307). Behind a row policy PostgreSQL takes a name filter to match one person,
 * and a table as small as the units, which is never analysed on its own, to hold one row.
 * With both guesses in one join it paired every unit with every person first, then read
 * all employees once for each pair. How many units a list of ids holds, it knows. What
 * else belongs to a person, a caller joins to the page, which is short.
 */
import { EMPLOYED_TODAY, TERM_TODAY } from "./employment-today";
import { likePattern } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";
import { POSITION_COVERS_TODAY } from "./staff-position-rule";

export type StaffPageQuery = {
  /** One person only; `null` for everybody. */
  employmentId: string | null;
  search: string | null;
  /** Only those without a position of today in the unit they work in. */
  missingPosition: boolean;
  /** The last person of the page before. */
  after: { name: string; id: string } | null;
  limit: number;
};

/**
 * A subquery with `employment_id`, `name`, `employee_no`, `job_title` and `unit_id`.
 * A statement that joins to it repeats the order, by name and then by id.
 */
export function staffPage(
  tx: Bun.SQL,
  ctx: SskActorContext,
  query: StaffPageQuery
) {
  const { tenantId, visibility, standing } = ctx;
  const units = visibility.all
    ? standing.units
    : standing.units.filter((unit) => visibility.unitIds.includes(unit.id));
  const searchLike = query.search ? likePattern(query.search) : null;
  const afterName = query.after?.name ?? null;
  const afterId = query.after?.id ?? null;

  return tx`
    SELECT e.id AS employment_id, p.display_name AS name, e.employee_no, t.job_title,
           u.unit_id
    FROM unnest(
      ${units.map((unit) => unit.id)}::uuid[],
      ${units.map((unit) => unit.officeId)}::uuid[]
    ) AS u (unit_id, office_id)
    JOIN awcms_hr_employment_terms t
      ON t.tenant_id = ${tenantId} AND t.office_id = u.office_id
     AND ${tx.unsafe(TERM_TODAY)}
    JOIN awcms_hr_employments e
      ON e.tenant_id = t.tenant_id AND e.id = t.employment_id
     AND ${tx.unsafe(EMPLOYED_TODAY)}
    JOIN awcms_profiles p
      ON p.tenant_id = e.tenant_id AND p.id = e.profile_id
     AND p.deleted_at IS NULL
    WHERE (${query.employmentId}::uuid IS NULL
           OR e.id = ${query.employmentId}::uuid)
      AND (${searchLike}::text IS NULL
           OR p.display_name ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${afterName}::text IS NULL
           OR (p.display_name, e.id) > (${afterName}::text, ${afterId}::uuid))
      AND (NOT ${query.missingPosition}::boolean OR NOT EXISTS (
        SELECT 1 FROM awcms_ssk_staff_positions sp
        WHERE sp.tenant_id = e.tenant_id AND sp.employment_id = e.id
          AND sp.unit_id = u.unit_id AND ${tx.unsafe(POSITION_COVERS_TODAY)}
      ))
    ORDER BY p.display_name ASC, e.id ASC
    LIMIT ${query.limit}
  `;
}
