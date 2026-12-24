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
import { TODAY_WIB } from "./employment-today";
import type { SskActorContext } from "./ssk-actor-context";
import { decodeStaffCursor, encodeStaffCursor } from "./staff-directory";
import { staffPage, type StaffPageQuery } from "./staff-page";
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

const POSITION_COLUMNS =
  "sp.tenant_id, sp.id, sp.unit_id, sp.rank_grade, sp.position_title, sp.travel_class, sp.effective_from";

/** A position as one JSON object, so a row can carry two of them; NULL when there is none. */
const positionJson = (position: string, unitName: string) => `
  CASE WHEN ${position}.id IS NOT NULL THEN jsonb_build_object(
    'id', ${position}.id, 'unitId', ${position}.unit_id, 'unitName', ${unitName},
    'rankGrade', ${position}.rank_grade, 'positionTitle', ${position}.position_title,
    'travelClass', ${position}.travel_class,
    'effectiveFrom', to_char(${position}.effective_from, 'YYYY-MM-DD')
  ) END
`;

/** One page of the employees in scope, each with the position in force and the next one. */
async function selectEntries(
  tx: Bun.SQL,
  ctx: SskActorContext,
  query: StaffPageQuery
): Promise<EntryRow[]> {
  return (await tx`
    SELECT s.employment_id, s.name, s.employee_no, pu.id AS unit_id,
           o.office_name AS unit_name, s.job_title,
           ${tx.unsafe(positionJson("cur", "co.office_name"))} AS current_position,
           ${tx.unsafe(positionJson("upc", "o.office_name"))} AS upcoming_position
    FROM (${staffPage(tx, ctx, query)}) s
    JOIN awcms_ssk_units pu
      ON pu.tenant_id = ${ctx.tenantId} AND pu.id = s.unit_id
    JOIN awcms_offices o
      ON o.tenant_id = pu.tenant_id AND o.id = pu.office_id
    LEFT JOIN LATERAL (
      SELECT ${tx.unsafe(POSITION_COLUMNS)}
      FROM awcms_ssk_staff_positions sp
      WHERE sp.tenant_id = pu.tenant_id AND sp.employment_id = s.employment_id
        AND ${tx.unsafe(POSITION_COVERS_TODAY)}
      LIMIT 1
    ) cur ON true
    LEFT JOIN awcms_ssk_units cu
      ON cu.tenant_id = cur.tenant_id AND cu.id = cur.unit_id
    LEFT JOIN awcms_offices co
      ON co.tenant_id = cu.tenant_id AND co.id = cu.office_id
    LEFT JOIN LATERAL (
      SELECT ${tx.unsafe(POSITION_COLUMNS)}
      FROM awcms_ssk_staff_positions sp
      WHERE sp.tenant_id = pu.tenant_id AND sp.employment_id = s.employment_id
        AND sp.voided_at IS NULL AND sp.unit_id = pu.id
        AND sp.effective_from > ${tx.unsafe(TODAY_WIB)}
      ORDER BY sp.effective_from
      LIMIT 1
    ) upc ON true
    ORDER BY s.name ASC, s.employment_id ASC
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
    missingPosition: query.missing,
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
    missingPosition: false,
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
