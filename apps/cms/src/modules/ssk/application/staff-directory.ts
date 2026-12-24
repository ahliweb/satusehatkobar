/**
 * The staff search behind the executor picker (REQ-007, REQ-035; contract operation
 * `sskStaffSearch`): employees by name, inside the units the caller's
 * `ssk.units.read` reaches, with the employee number ALREADY MASKED.
 *
 * Only a person who works in a unit of the scope today is listed
 * (`employment-today.ts`). The rank and the position are the recorded position in force
 * today (`staff-position-rule.ts`), else the job title of the term. Nothing here
 * returns an e-mail, a phone number or the full employee number; a search matches the
 * name only, so the endpoint cannot be used to look a person up by number.
 */
import { maskEmployeeNumber } from "../domain/duty-order-snapshot";
import type { StaffQuery } from "../domain/duty-order-validation";
import { isUuid } from "../domain/master-data-validation";
import { EMPLOYED_TODAY, TERM_TODAY } from "./employment-today";
import { likePattern } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";
import { POSITION_IN_FORCE } from "./staff-position-rule";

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

    // Anybody can write a cursor. No name in the database holds a NUL, which it cannot store.
    return typeof parsed.n === "string" &&
      parsed.n.length <= 300 &&
      !parsed.n.includes("\u0000") &&
      isUuid(parsed.i)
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
     AND ${tx.unsafe(TERM_TODAY)}
    JOIN awcms_ssk_units pu
      ON pu.tenant_id = t.tenant_id AND pu.office_id = t.office_id
    JOIN awcms_offices o
      ON o.tenant_id = pu.tenant_id AND o.id = pu.office_id
    LEFT JOIN awcms_ssk_staff_positions sp
      ON sp.tenant_id = e.tenant_id AND sp.employment_id = e.id
     AND ${tx.unsafe(POSITION_IN_FORCE)}
    WHERE e.tenant_id = ${ctx.tenantId}
      AND ${tx.unsafe(EMPLOYED_TODAY)}
      AND p.deleted_at IS NULL
      AND (${ctx.settings.scopeAll}::boolean
           OR pu.id = ANY (${ctx.visibility.unitIds as string[]}::uuid[]))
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
