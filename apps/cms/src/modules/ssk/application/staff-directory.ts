/**
 * The staff search behind the executor picker (REQ-007, REQ-035; contract operation
 * `sskStaffSearch`): employees by name, inside the units the caller's
 * `ssk.units.read` reaches, with the employee number ALREADY MASKED.
 *
 * Only a person with an active employment and a current term in a unit of the
 * scope is listed. The rank and the position are the staff position in force today,
 * else the job title of the current term. Nothing here returns an e-mail, a phone
 * number or the full employee number; a search matches the name only, so the
 * endpoint cannot be used to look a person up by number.
 */
import { maskEmployeeNumber } from "../domain/duty-order-snapshot";
import type { StaffQuery } from "../domain/duty-order-validation";
import { likePattern } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";

export type StaffView = {
  employmentId: string;
  name: string;
  nipMasked: string | null;
  rankGrade: string | null;
  positionTitle: string;
  unitName: string;
};

type StaffRow = {
  employment_id: string;
  name: string;
  employee_no: string | null;
  rank_grade: string | null;
  position_title: string | null;
  unit_name: string;
};

/** The cursor is the last name and id of a page, written as one opaque text. */
export function encodeStaffCursor(name: string, id: string): string {
  return Buffer.from(JSON.stringify({ n: name, i: id }), "utf8").toString(
    "base64url"
  );
}

export function decodeStaffCursor(
  cursor: string
): { name: string; id: string } | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8")
    ) as { n?: unknown; i?: unknown };

    return typeof parsed.n === "string" &&
      parsed.n.length <= 300 &&
      typeof parsed.i === "string" &&
      /^[0-9a-f-]{36}$/i.test(parsed.i)
      ? { name: parsed.n, id: parsed.i }
      : null;
  } catch {
    return null;
  }
}

export type StaffSearchOutcome =
  | { outcome: "ok"; items: StaffView[]; nextCursor: string | null }
  | { outcome: "bad_cursor" };

export async function searchStaff(
  tx: Bun.SQL,
  ctx: SskActorContext,
  query: StaffQuery
): Promise<StaffSearchOutcome> {
  const cursor = query.cursor ? decodeStaffCursor(query.cursor) : null;

  if (query.cursor && !cursor) {
    return { outcome: "bad_cursor" };
  }

  const searchLike = query.search ? likePattern(query.search) : null;
  const cursorName = cursor ? cursor.name : null;
  const cursorId = cursor ? cursor.id : null;

  const rows = (await tx`
    SELECT e.id AS employment_id, p.display_name AS name, e.employee_no,
           sp.rank_grade,
           coalesce(sp.position_title, t.job_title) AS position_title,
           o.office_name AS unit_name
    FROM awcms_hr_employments e
    JOIN awcms_profiles p
      ON p.tenant_id = e.tenant_id AND p.id = e.profile_id
    JOIN awcms_hr_employment_terms t
      ON t.tenant_id = e.tenant_id AND t.employment_id = e.id
     AND t.effective_to IS NULL AND t.status <> 'terminated'
    JOIN awcms_ssk_units u
      ON u.tenant_id = t.tenant_id AND u.office_id = t.office_id
    JOIN awcms_offices o
      ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN awcms_ssk_staff_positions sp
      ON sp.tenant_id = e.tenant_id AND sp.employment_id = e.id
     AND sp.effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date
     AND (sp.effective_to IS NULL
          OR sp.effective_to > (now() AT TIME ZONE 'Asia/Jakarta')::date)
    WHERE e.tenant_id = ${ctx.tenantId}
      AND e.deleted_at IS NULL AND e.terminated_on IS NULL
      AND p.deleted_at IS NULL
      AND (${ctx.settings.scopeAll}::boolean
           OR u.id = ANY (${ctx.visibility.unitIds as string[]}::uuid[]))
      AND (${searchLike}::text IS NULL
           OR p.display_name ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${cursorName}::text IS NULL
           OR (p.display_name, e.id) > (${cursorName}::text, ${cursorId}::uuid))
    ORDER BY p.display_name ASC, e.id ASC
    LIMIT ${query.limit + 1}
  `) as StaffRow[];

  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];

  return {
    outcome: "ok",
    items: page.map((row) => ({
      employmentId: row.employment_id,
      name: row.name,
      nipMasked: maskEmployeeNumber(row.employee_no),
      rankGrade: row.rank_grade,
      positionTitle: row.position_title ?? "-",
      unitName: row.unit_name
    })),
    nextCursor:
      rows.length > query.limit && last
        ? encodeStaffCursor(last.name, last.employment_id)
        : null
  };
}
