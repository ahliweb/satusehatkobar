/**
 * The recorded rank, position and travel class of an employee (REQ-078, REQ-007;
 * ADR-SSK-0004): which one is in force, the list an administrator works through, and
 * the write.
 *
 * A row is never rewritten. A new position closes the one that covers its start day
 * and runs until the next recorded one; an entry with the same start day replaces the
 * recorded one, which is voided and kept (`sql/9029` refuses anything else).
 *
 * The person stays in `hr_workforce` and `profile_identity`: the name and the masked
 * employee number are read here and never copied.
 */
import { maskEmployeeNumber } from "../domain/duty-order-snapshot";
import type {
  StaffPositionQuery,
  StaffPositionWriteInput,
  TravelClass
} from "../domain/staff-position-validation";
import { EMPLOYED_TODAY, TERM_TODAY, TODAY_WIB } from "./employment-today";
import { likePattern } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";
import { decodeStaffCursor, encodeStaffCursor } from "./staff-directory";
import { POSITION_COVERS_TODAY } from "./staff-position-rule";

export type StaffPositionView = {
  id: string;
  unitId: string;
  unitName: string;
  rankGrade: string | null;
  positionTitle: string;
  travelClass: TravelClass;
  effectiveFrom: string;
};

export type StaffPositionEntry = {
  employmentId: string;
  name: string;
  nipMasked: string | null;
  unitId: string;
  unitName: string;
  jobTitle: string | null;
  /** In force today. Recorded for a former unit when its `unitId` is not the employee's. */
  current: StaffPositionView | null;
  /** The next one recorded for the employee's unit. */
  upcoming: StaffPositionView | null;
};

type EntryRow = {
  employment_id: string;
  name: string;
  employee_no: string | null;
  unit_id: string;
  unit_name: string;
  job_title: string | null;
  current_position: StaffPositionView | null;
  upcoming_position: StaffPositionView | null;
};

/** The position `sp` as one JSON object, so a row can carry two of them. */
const POSITION_JSON = `
  jsonb_build_object(
    'id', sp.id, 'unitId', sp.unit_id, 'unitName', so.office_name,
    'rankGrade', sp.rank_grade, 'positionTitle', sp.position_title,
    'travelClass', sp.travel_class,
    'effectiveFrom', to_char(sp.effective_from, 'YYYY-MM-DD')
  ) AS position
`;

/**
 * The active employees of the units in scope, each with the position in force and the
 * next one. `employmentId` narrows it to one person.
 */
async function selectEntries(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filter: {
    employmentId: string | null;
    search: string | null;
    missing: boolean;
    after: { name: string; id: string } | null;
    limit: number;
  }
): Promise<EntryRow[]> {
  const searchLike = filter.search ? likePattern(filter.search) : null;
  const afterName = filter.after?.name ?? null;
  const afterId = filter.after?.id ?? null;

  return (await tx`
    SELECT e.id AS employment_id, p.display_name AS name, e.employee_no,
           pu.id AS unit_id, o.office_name AS unit_name, t.job_title,
           cur.position AS current_position, upc.position AS upcoming_position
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
    LEFT JOIN LATERAL (
      SELECT sp.unit_id, ${tx.unsafe(POSITION_JSON)}
      FROM awcms_ssk_staff_positions sp
      JOIN awcms_ssk_units su ON su.tenant_id = sp.tenant_id AND su.id = sp.unit_id
      JOIN awcms_offices so ON so.tenant_id = su.tenant_id AND so.id = su.office_id
      WHERE sp.tenant_id = e.tenant_id AND sp.employment_id = e.id
        AND ${tx.unsafe(POSITION_COVERS_TODAY)}
      LIMIT 1
    ) cur ON true
    LEFT JOIN LATERAL (
      SELECT ${tx.unsafe(POSITION_JSON)}
      FROM awcms_ssk_staff_positions sp
      JOIN awcms_ssk_units su ON su.tenant_id = sp.tenant_id AND su.id = sp.unit_id
      JOIN awcms_offices so ON so.tenant_id = su.tenant_id AND so.id = su.office_id
      WHERE sp.tenant_id = e.tenant_id AND sp.employment_id = e.id
        AND sp.voided_at IS NULL AND sp.unit_id = pu.id
        AND sp.effective_from > ${tx.unsafe(TODAY_WIB)}
      ORDER BY sp.effective_from
      LIMIT 1
    ) upc ON true
    WHERE e.tenant_id = ${ctx.tenantId}
      AND ${tx.unsafe(EMPLOYED_TODAY)}
      AND p.deleted_at IS NULL
      AND (${ctx.settings.scopeAll}::boolean
           OR pu.id = ANY (${ctx.visibility.unitIds as string[]}::uuid[]))
      AND (${filter.employmentId}::uuid IS NULL OR e.id = ${filter.employmentId}::uuid)
      AND (${searchLike}::text IS NULL
           OR p.display_name ILIKE ${searchLike}::text ESCAPE '\\')
      AND (NOT ${filter.missing}::boolean OR cur.unit_id IS DISTINCT FROM pu.id)
      AND (${afterName}::text IS NULL
           OR (p.display_name, e.id) > (${afterName}::text, ${afterId}::uuid))
    ORDER BY p.display_name ASC, e.id ASC
    LIMIT ${filter.limit}
  `) as EntryRow[];
}

function toEntry(row: EntryRow): StaffPositionEntry {
  return {
    employmentId: row.employment_id,
    name: row.name,
    nipMasked: maskEmployeeNumber(row.employee_no),
    unitId: row.unit_id,
    unitName: row.unit_name,
    jobTitle: row.job_title,
    current: row.current_position,
    upcoming: row.upcoming_position
  };
}

export type StaffPositionListOutcome =
  | { outcome: "ok"; items: StaffPositionEntry[]; nextCursor: string | null }
  | { outcome: "bad_cursor" };

export async function listStaffPositions(
  tx: Bun.SQL,
  ctx: SskActorContext,
  query: StaffPositionQuery
): Promise<StaffPositionListOutcome> {
  const after = query.cursor ? decodeStaffCursor(query.cursor) : null;

  if (query.cursor && !after) {
    return { outcome: "bad_cursor" };
  }

  const rows = await selectEntries(tx, ctx, {
    employmentId: null,
    search: query.search,
    missing: query.missing,
    after,
    limit: query.limit + 1
  });
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];

  return {
    outcome: "ok",
    items: page.map(toEntry),
    nextCursor:
      rows.length > query.limit && last
        ? encodeStaffCursor(last.name, last.employment_id)
        : null
  };
}

/** One employee as the list shows them, or `null` outside the scope. */
export async function readStaffPositionEntry(
  tx: Bun.SQL,
  ctx: SskActorContext,
  employmentId: string
): Promise<StaffPositionEntry | null> {
  const rows = await selectEntries(tx, ctx, {
    employmentId,
    search: null,
    missing: false,
    after: null,
    limit: 1
  });

  return rows[0] ? toEntry(rows[0]) : null;
}

export type RecordPositionOutcome =
  | { outcome: "ok"; positionId: string; entry: StaffPositionEntry }
  /** Unknown, left, without a unit or outside the scope: one answer for all. */
  | { outcome: "employee_not_found" }
  /** The person came to the present unit on `since`, after the given day. */
  | { outcome: "before_transfer"; since: string }
  /** The person leaves the present unit on `leaves`, on or before the given day. */
  | { outcome: "after_departure"; leaves: string }
  /** A position of the same unit already began between the given day and today. */
  | { outcome: "later_position" };

type Obstacles = {
  since: string | null;
  leaves: string | null;
  later: boolean;
};

/**
 * What stands in the way of a position that begins on `day` in the unit of `employee`.
 * `since` is the day their last term at another office ended, `null` for someone who
 * never moved; `leaves` is the first day they no longer work in the unit, `null` unless
 * a transfer or an ending is recorded ahead of its day.
 */
async function readObstacles(
  tx: Bun.SQL,
  ctx: SskActorContext,
  employee: StaffPositionEntry,
  day: string
): Promise<Obstacles> {
  const rows = (await tx`
    SELECT
      to_char(max(t.effective_to) FILTER (
        WHERE t.effective_to <= ${tx.unsafe(TODAY_WIB)}
          AND t.office_id IS DISTINCT FROM u.office_id
      ), 'YYYY-MM-DD') AS since,
      to_char(min(t.effective_from) FILTER (
        WHERE t.effective_from > ${tx.unsafe(TODAY_WIB)}
          AND (t.status = 'terminated' OR t.office_id IS DISTINCT FROM u.office_id)
      ), 'YYYY-MM-DD') AS leaves,
      EXISTS (
        SELECT 1 FROM awcms_ssk_staff_positions sp
        WHERE sp.tenant_id = ${ctx.tenantId}
          AND sp.employment_id = ${employee.employmentId}::uuid
          AND sp.voided_at IS NULL AND sp.unit_id = ${employee.unitId}::uuid
          AND sp.effective_from > ${day}::date
          AND sp.effective_from <= ${tx.unsafe(TODAY_WIB)}
      ) AS later
    FROM awcms_hr_employment_terms t
    JOIN awcms_ssk_units u
      ON u.tenant_id = t.tenant_id AND u.id = ${employee.unitId}::uuid
    WHERE t.tenant_id = ${ctx.tenantId}
      AND t.employment_id = ${employee.employmentId}::uuid
  `) as Obstacles[];

  return rows[0]!;
}

/**
 * Records a position from `effectiveFrom`. The row of the employment is locked first,
 * the same row the personnel module locks before it changes where somebody works. So
 * two entries for one person follow each other, and nobody moves while one is written.
 */
export async function recordStaffPosition(
  tx: Bun.SQL,
  ctx: SskActorContext,
  input: StaffPositionWriteInput
): Promise<RecordPositionOutcome> {
  const { employmentId, effectiveFrom } = input;

  await tx`
    SELECT id FROM awcms_hr_employments
    WHERE tenant_id = ${ctx.tenantId} AND id = ${employmentId}::uuid
    FOR NO KEY UPDATE
  `;

  const employee = await readStaffPositionEntry(tx, ctx, employmentId);

  if (!employee) {
    return { outcome: "employee_not_found" };
  }

  const { since, leaves, later } = await readObstacles(
    tx,
    ctx,
    employee,
    effectiveFrom
  );

  if (since !== null && effectiveFrom < since) {
    return { outcome: "before_transfer", since };
  }

  if (leaves !== null && effectiveFrom >= leaves) {
    return { outcome: "after_departure", leaves };
  }

  if (later) {
    return { outcome: "later_position" };
  }

  // Replaced by this entry: the same start day, or a later start that was recorded for
  // a unit the person no longer works in. The day is not before the transfer, so none
  // of these was in force while the person worked there.
  await tx`
    UPDATE awcms_ssk_staff_positions
    SET voided_at = now(), voided_by = ${ctx.actorId}::uuid
    WHERE tenant_id = ${ctx.tenantId} AND employment_id = ${employmentId}::uuid
      AND voided_at IS NULL
      AND (effective_from = ${effectiveFrom}::date
           OR (effective_from > ${effectiveFrom}::date
               AND unit_id <> ${employee.unitId}::uuid))
  `;
  await tx`
    UPDATE awcms_ssk_staff_positions
    SET effective_to = ${effectiveFrom}::date
    WHERE tenant_id = ${ctx.tenantId} AND employment_id = ${employmentId}::uuid
      AND voided_at IS NULL AND effective_from < ${effectiveFrom}::date
      AND (effective_to IS NULL OR effective_to > ${effectiveFrom}::date)
  `;

  const written = (await tx`
    INSERT INTO awcms_ssk_staff_positions (
      tenant_id, employment_id, unit_id, rank_grade, position_title, travel_class,
      effective_from, effective_to, created_by
    )
    SELECT ${ctx.tenantId}::uuid, ${employmentId}::uuid, ${employee.unitId}::uuid,
           ${input.rankGrade}::text, ${input.positionTitle}::text,
           ${input.travelClass}::text, ${effectiveFrom}::date, min(n.effective_from),
           ${ctx.actorId}::uuid
    FROM awcms_ssk_staff_positions n
    WHERE n.tenant_id = ${ctx.tenantId} AND n.employment_id = ${employmentId}::uuid
      AND n.voided_at IS NULL AND n.effective_from > ${effectiveFrom}::date
    RETURNING id
  `) as { id: string }[];
  const entry = await readStaffPositionEntry(tx, ctx, employmentId);

  if (!entry) {
    // Undoes the write: what was recorded and what the caller is told never differ.
    throw new Error("ssk: a recorded staff position cannot be read back.");
  }

  return { outcome: "ok", positionId: written[0]!.id, entry };
}
