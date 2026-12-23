/**
 * Writing a duty order draft (REQ-005 to REQ-011, REQ-051): the draft itself, its
 * executors and destinations, its cost lines, the assignment conflict check and the
 * submission that freezes the content into a round (ALG-002, ALG-005, ALG-006).
 *
 * Two layers decide every move, and they agree:
 *   - this file checks each rule first, so the caller gets the contract's error code
 *     with the right words (a team member who is not the creator is told it is
 *     forbidden, a stale version is told it is stale);
 *   - the guards and policies of `sql/9013` repeat it for every role that can reach
 *     the tables. A refusal the database raises after this file allowed the move (a
 *     race: another submission took the same executor first) is classified from its
 *     tag and answered the same way.
 *
 * Reads are narrowed to the scope of the caller's permission with the explicit
 * predicate of `duty-order-directory.ts` (the API's own copy of the rule); row level
 * security is the second.
 *
 * Money is text end to end. The client's amounts are never read: the amount of a
 * line is computed here with whole cents and by the database as a generated column,
 * and the two are compared (REQ-009, ALG-006).
 */
import { randomInt } from "node:crypto";

import {
  centsOf,
  destinationRangeErrors,
  moneyText,
  submissionGaps,
  DUTY_MESSAGES,
  type ConflictCheckInput,
  type CostsWriteInput,
  type DestinationInput,
  type DutyOrderCreateInput,
  type DutyOrderUpdateInput
} from "../domain/duty-order-validation";
import {
  changedSections,
  contentSha256,
  identitiesWithBudgetCodes,
  splitSnapshot,
  type CanonicalValue
} from "../domain/duty-order-snapshot";
import type { FieldError } from "../domain/master-data-validation";
import { resolveEffectivePolicy } from "./approval-policy-directory";
import { findUnlistedCodes } from "./budget-code-directory";
import {
  getDutyOrder,
  scopePredicate,
  type ApprovalStepView,
  type DutyOrder
} from "./duty-order-directory";
import { readRoundSteps } from "./duty-order-approval";
import { EMPLOYED_TODAY, TERM_TODAY } from "./employment-today";
import {
  readCostLines,
  readDestinations,
  readMemberFacts,
  type CostLineView
} from "./duty-order-parts";
import {
  enterSskActorContext,
  type SskActorContext
} from "./ssk-actor-context";

// --- database refusals -------------------------------------------------------------------

export type DraftDbFailure =
  | { kind: "NOT_CREATOR" }
  | { kind: "STATE_CONFLICT" }
  | { kind: "DESTINATION_OUT_OF_RANGE" }
  | { kind: "MEMBER_NOT_ACTIVE" }
  | { kind: "MEMBER_HAS_COST" }
  | { kind: "BUDGET_CODE_NOT_LISTED" }
  | { kind: "MEMBER_CONFLICT"; trackingCodes: string[] }
  | { kind: "INCOMPLETE" }
  | { kind: "UNIT_INACTIVE" }
  | { kind: "AGENDA_NOT_CONFIRMED" }
  | { kind: "TRACKING_CODE_TAKEN" }
  | { kind: "POLICY_NOT_PUBLISHED" }
  | { kind: "NO_ELIGIBLE_APPROVER"; stepNo: number; roleKey: string }
  | { kind: "REASON_REQUIRED" }
  | { kind: "SELF_DECISION" }
  | { kind: "NOT_OFFICE_HOLDER" }
  | { kind: "STALE_ROUND" }
  | { kind: "ALREADY_DECIDED" }
  | { kind: "ORDER_NOT_APPROVED" }
  | { kind: "SCOPE_DENIED" };

type PgErrorShape = {
  errno?: string | number;
  message?: string;
  detail?: string;
  constraint?: string;
};

/**
 * Reads a PostgreSQL error raised by the guards of `sql/9013`. `null` for any other
 * error, which the caller rethrows. Call it on an error caught around a SAVEPOINT,
 * so the transaction is still usable.
 */
export function classifyDraftError(error: unknown): DraftDbFailure | null {
  if (!(error instanceof Bun.SQL.PostgresError)) {
    return null;
  }

  const pg = error as unknown as PgErrorShape;
  const errno = String(pg.errno ?? "");
  const tag = /\[([A-Z_]+)\]/.exec(pg.message ?? "")?.[1] ?? null;

  switch (tag) {
    case "NOT_CREATOR":
    case "AGENDA_IMMUTABLE":
    case "MEMBER_IMMUTABLE":
      return { kind: "NOT_CREATOR" };
    case "CONTENT_FROZEN":
    case "INVALID_TRANSITION":
    case "ROW_VERSION":
    case "ORDER_NOT_DRAFT":
    case "ROUND_MISMATCH":
      return { kind: "STATE_CONFLICT" };
    case "DESTINATION_OUT_OF_RANGE":
      return { kind: "DESTINATION_OUT_OF_RANGE" };
    case "MEMBER_NOT_ACTIVE":
      return { kind: "MEMBER_NOT_ACTIVE" };
    case "MEMBER_CONFLICT":
      return {
        kind: "MEMBER_CONFLICT",
        trackingCodes: (pg.detail ?? "").split(",").filter(Boolean)
      };
    case "BUDGET_CODE_NOT_LISTED":
      return { kind: "BUDGET_CODE_NOT_LISTED" };
    case "INCOMPLETE":
      return { kind: "INCOMPLETE" };
    case "UNIT_INACTIVE":
      return { kind: "UNIT_INACTIVE" };
    case "AGENDA_NOT_CONFIRMED":
      return { kind: "AGENDA_NOT_CONFIRMED" };
    case "POLICY_NOT_PUBLISHED":
      return { kind: "POLICY_NOT_PUBLISHED" };
    case "POLICY_MISMATCH":
    case "STEP_NOT_PLANNED":
      return { kind: "STATE_CONFLICT" };
    case "NO_ELIGIBLE_APPROVER": {
      const [stepNo, roleKey] = (pg.detail ?? "").split(",");

      return {
        kind: "NO_ELIGIBLE_APPROVER",
        stepNo: Number(stepNo) || 0,
        roleKey: roleKey ?? ""
      };
    }
    case "REASON_REQUIRED":
      return { kind: "REASON_REQUIRED" };
    case "SELF_DECISION":
      return { kind: "SELF_DECISION" };
    case "NOT_OFFICE_HOLDER":
      return { kind: "NOT_OFFICE_HOLDER" };
    case "STALE_ROUND":
      return { kind: "STALE_ROUND" };
    case "ALREADY_DECIDED":
      return { kind: "ALREADY_DECIDED" };
    case "ORDER_NOT_APPROVED":
      return { kind: "ORDER_NOT_APPROVED" };
    default:
      break;
  }

  // The backstops of `sql/9001`: one decision per step, one per person per round.
  if (errno === "23505") {
    if ((pg.constraint ?? "") === "awcms_ssk_approval_decisions_step_key") {
      return { kind: "ALREADY_DECIDED" };
    }

    if (
      (pg.constraint ?? "") === "awcms_ssk_approval_decisions_round_person_key"
    ) {
      return { kind: "SELF_DECISION" };
    }
  }

  if (
    errno === "23505" &&
    (pg.constraint ?? "") === "awcms_ssk_duty_orders_tracking_code_key"
  ) {
    return { kind: "TRACKING_CODE_TAKEN" };
  }

  // The executor still has cost lines: the composite foreign key of `sql/9012`.
  if (
    errno === "23503" &&
    (pg.constraint ?? "").includes("cost_lines_member_fkey")
  ) {
    return { kind: "MEMBER_HAS_COST" };
  }

  // A row level security refusal of a write: the scope does not reach the row.
  if (errno === "42501") {
    return { kind: "SCOPE_DENIED" };
  }

  return null;
}

// --- shared reads -------------------------------------------------------------------------

type StoredOrder = {
  id: string;
  unit_id: string;
  org_level: string;
  agenda_id: string | null;
  agenda_snapshot: unknown;
  title: string;
  task_text: string;
  basis_text: string | null;
  starts_on: string;
  ends_on: string;
  depart_from: string | null;
  transport_mode: string | null;
  has_cost: boolean;
  status: string;
  current_round: number;
  row_version: number;
  created_by: string;
  tracking_code: string;
  unit_name: string;
  letter_code: string;
};

/** Reads and locks one duty order in the scope of the actor's context. */
async function lockOrder(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string
): Promise<StoredOrder | null> {
  const rows = (await tx`
    SELECT d.id, d.unit_id, u.org_level, d.agenda_id, d.agenda_snapshot,
           d.title, d.task_text, d.basis_text,
           to_char(d.starts_on, 'YYYY-MM-DD') AS starts_on,
           to_char(d.ends_on, 'YYYY-MM-DD') AS ends_on,
           d.depart_from, d.transport_mode, d.has_cost, d.status,
           d.current_round::int AS current_round, d.row_version, d.created_by,
           d.tracking_code, o.office_name AS unit_name, u.letter_code
    FROM awcms_ssk_duty_orders d
    JOIN awcms_ssk_units u ON u.tenant_id = d.tenant_id AND u.id = d.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
      AND ${scopePredicate(tx, ctx)}
    FOR UPDATE OF d
  `) as StoredOrder[];

  return rows[0] ?? null;
}

async function todayInJakarta(tx: Bun.SQL): Promise<string> {
  const rows = (await tx`
    SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date)::text AS today
  `) as { today: string }[];

  return rows[0]!.today;
}

/**
 * The units the caller may pick executors from: the reach of `ssk.units.read` (the
 * permission of the staff search). The reach is read with that permission and the
 * request's own context is opened again afterwards.
 */
async function staffReach(
  tx: Bun.SQL,
  ctx: SskActorContext
): Promise<{ all: boolean; unitIds: readonly string[] }> {
  const reach = await enterSskActorContext(tx, {
    tenantId: ctx.tenantId,
    tenantUserId: ctx.actorId,
    permissionKey: "ssk.units.read"
  });

  await enterSskActorContext(tx, {
    tenantId: ctx.tenantId,
    tenantUserId: ctx.actorId,
    permissionKey: ctx.permissionKey
  });

  return { all: reach.settings.scopeAll, unitIds: reach.visibility.unitIds };
}

/** The employments, of those asked for, that are active and reachable by the staff search. */
async function selectableEmployments(
  tx: Bun.SQL,
  ctx: SskActorContext,
  employmentIds: readonly string[]
): Promise<Set<string>> {
  const reach = await staffReach(tx, ctx);
  const rows = (await tx`
    SELECT e.id
    FROM awcms_hr_employments e
    JOIN awcms_hr_employment_terms t
      ON t.tenant_id = e.tenant_id AND t.employment_id = e.id
     AND ${tx.unsafe(TERM_TODAY)}
    JOIN awcms_ssk_units u
      ON u.tenant_id = t.tenant_id AND u.office_id = t.office_id
    WHERE e.tenant_id = ${ctx.tenantId}
      AND e.id = ANY (${employmentIds as string[]}::uuid[])
      AND ${tx.unsafe(EMPLOYED_TODAY)}
      AND (${reach.all}::boolean OR u.id = ANY (${reach.unitIds as string[]}::uuid[]))
  `) as { id: string }[];

  return new Set(rows.map((row) => row.id));
}

// --- create -------------------------------------------------------------------------------

export type CreateOutcome =
  | { outcome: "ok"; dutyOrder: DutyOrder }
  | { outcome: "scope_denied" }
  | { outcome: "invalid"; fields: FieldError[] };

const TRACKING_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * A random lookup code, deliberately not the letter number (`ST-` and eight
 * characters of a 32 letter alphabet without look-alike letters).
 */
export function newTrackingCode(): string {
  let code = "";

  for (let index = 0; index < 8; index += 1) {
    code += TRACKING_ALPHABET[randomInt(TRACKING_ALPHABET.length)];
  }

  return `ST-${code}`;
}

type AgendaRow = {
  id: string;
  title: string;
  status: string;
  starts_at: Date | string;
  ends_at: Date | string;
  location_text: string;
  region_code: string | null;
  starts_day: string;
  ends_day: string;
};

export async function createDutyOrder(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  input: DutyOrderCreateInput
): Promise<CreateOutcome> {
  // The API's own copy of the scope rule: the unit must be one the caller's
  // `ssk.duty_orders.create` reaches. Row level security is the second copy.
  if (
    !ctx.settings.scopeAll &&
    !ctx.visibility.unitIds.includes(input.unitId)
  ) {
    return { outcome: "scope_denied" };
  }

  const units = (await tx`
    SELECT u.status FROM awcms_ssk_units u
    WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${input.unitId}::uuid
  `) as { status: string }[];

  if (units.length === 0) {
    return {
      outcome: "invalid",
      fields: [{ field: "unitId", message: "Unit tidak ditemukan." }]
    };
  }

  if (units[0]!.status !== "active") {
    return {
      outcome: "invalid",
      fields: [{ field: "unitId", message: "Unit tidak aktif." }]
    };
  }

  const today = await todayInJakarta(tx);
  let title = input.title;
  let startsOn = today;
  let endsOn = today;
  let snapshot: CanonicalValue | null = null;

  if (input.agendaId) {
    const agendas = (await tx`
      SELECT a.id, a.title, a.status, a.starts_at, a.ends_at, a.location_text,
             a.region_code,
             ((a.starts_at AT TIME ZONE 'Asia/Jakarta')::date)::text AS starts_day,
             ((a.ends_at AT TIME ZONE 'Asia/Jakarta')::date)::text AS ends_day
      FROM awcms_ssk_agendas a
      WHERE a.tenant_id = ${ctx.tenantId} AND a.id = ${input.agendaId}::uuid
        AND (
          ${ctx.settings.scopeAll}::boolean
          OR a.unit_id = ANY (${ctx.visibility.unitIds as string[]}::uuid[])
          OR (${ctx.settings.scopeOwn}::boolean AND a.created_by = ${ctx.actorId}::uuid)
        )
    `) as AgendaRow[];
    const agenda = agendas[0];

    if (!agenda) {
      return {
        outcome: "invalid",
        fields: [{ field: "agendaId", message: DUTY_MESSAGES.agendaNotFound }]
      };
    }

    if (agenda.status !== "confirmed") {
      return {
        outcome: "invalid",
        fields: [
          { field: "agendaId", message: DUTY_MESSAGES.agendaNotConfirmed }
        ]
      };
    }

    // REQ-005: the title, the time and the place are COPIED, so a later change of
    // the agenda does not change the letter.
    title = title ?? agenda.title;
    startsOn = agenda.starts_day;
    endsOn = agenda.ends_day;
    snapshot = {
      agendaId: agenda.id,
      title: agenda.title,
      startsAt: new Date(agenda.starts_at).toISOString(),
      endsAt: new Date(agenda.ends_at).toISOString(),
      locationText: agenda.location_text,
      regionCode: agenda.region_code
    };
  }

  let id: string | null = null;
  let failure: DraftDbFailure | null = null;

  for (let attempt = 0; attempt < 5 && id === null; attempt += 1) {
    failure = null;

    try {
      id = await tx.savepoint(async (sp) => {
        const created = (await sp`
          INSERT INTO awcms_ssk_duty_orders (
            tenant_id, tracking_code, unit_id, agenda_id, agenda_snapshot,
            title, task_text, starts_on, ends_on, created_by
          )
          VALUES (
            ${ctx.tenantId}, ${newTrackingCode()}, ${input.unitId}::uuid,
            ${input.agendaId}::uuid,
            ${snapshot}::jsonb,
            ${title as string}, '', ${startsOn}::date, ${endsOn}::date,
            ${ctx.actorId}::uuid
          )
          RETURNING id
        `) as { id: string }[];

        return created[0]!.id;
      });
    } catch (error) {
      // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
      // savepoint has been rolled back and the transaction is still usable.
      failure = classifyDraftError(error);

      if (!failure) {
        throw error;
      }

      if (failure.kind !== "TRACKING_CODE_TAKEN") {
        break;
      }
    }
  }

  if (!id) {
    if (failure?.kind === "TRACKING_CODE_TAKEN") {
      throw new Error("ssk: no free tracking code after five tries");
    }

    return failure?.kind === "AGENDA_NOT_CONFIRMED"
      ? {
          outcome: "invalid",
          fields: [
            { field: "agendaId", message: DUTY_MESSAGES.agendaNotConfirmed }
          ]
        }
      : { outcome: "scope_denied" };
  }

  const dutyOrder = await getDutyOrder(tx, ctx, id);

  if (!dutyOrder) {
    throw new Error("ssk: the duty order draft just written cannot be read");
  }

  return { outcome: "ok", dutyOrder };
}

// --- update -------------------------------------------------------------------------------

export type UpdateOutcome =
  | { outcome: "ok"; dutyOrder: DutyOrder }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "state_conflict" }
  | { outcome: "scope_denied" }
  | { outcome: "invalid"; fields: FieldError[] };

type ExistingMember = { id: string; employment_id: string };

export async function updateDutyOrder(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  input: DutyOrderUpdateInput
): Promise<UpdateOutcome> {
  const stored = await lockOrder(tx, ctx, dutyOrderId);

  if (!stored) {
    return { outcome: "not_found" };
  }

  if (stored.row_version !== input.rowVersion) {
    return { outcome: "stale" };
  }

  if (stored.status !== "draft" && stored.status !== "returned") {
    return { outcome: "state_conflict" };
  }

  if (stored.created_by !== ctx.actorId) {
    return { outcome: "scope_denied" };
  }

  const startsOn = input.startsOn ?? stored.starts_on;
  const endsOn = input.endsOn ?? stored.ends_on;
  const fields: FieldError[] = [];

  if (endsOn < startsOn) {
    fields.push({ field: "endsOn", message: DUTY_MESSAGES.periodOrder });
  }

  const datesChanged =
    startsOn !== stored.starts_on || endsOn !== stored.ends_on;

  if (fields.length === 0 && input.destinations) {
    fields.push(
      ...destinationRangeErrors(input.destinations, startsOn, endsOn)
    );
  } else if (fields.length === 0 && datesChanged) {
    const kept = await readDestinations(tx, ctx.tenantId, dutyOrderId);

    if (destinationRangeErrors(kept, startsOn, endsOn).length > 0) {
      for (const key of ["startsOn", "endsOn"] as const) {
        if (input[key] !== undefined) {
          fields.push({
            field: key,
            message: "Tanggal ST memotong tujuan yang sudah ada."
          });
        }
      }
    }
  }

  if (input.members) {
    const selectable = await selectableEmployments(
      tx,
      ctx,
      input.members.map((member) => member.employmentId)
    );

    input.members.forEach((member, index) => {
      if (!selectable.has(member.employmentId)) {
        fields.push({
          field: `members.${index}.employmentId`,
          message: DUTY_MESSAGES.memberNotFound
        });
      }
    });
  }

  if (fields.length > 0) {
    return { outcome: "invalid", fields };
  }

  let failure: DraftDbFailure | null = null;
  let updated = 0;

  try {
    updated = await tx.savepoint(async (sp) => {
      // Destinations first (the old ones go before the dates change, the new ones
      // come after), so the guards see a consistent order at every step.
      if (input.destinations) {
        await sp`
          DELETE FROM awcms_ssk_duty_order_destinations
          WHERE tenant_id = ${ctx.tenantId} AND duty_order_id = ${dutyOrderId}::uuid
        `;
      }

      const rows = (await sp`
        UPDATE awcms_ssk_duty_orders
        SET title = ${input.title ?? stored.title},
            task_text = ${input.taskText ?? stored.task_text},
            basis_text = ${input.basisText === undefined ? stored.basis_text : input.basisText},
            starts_on = ${startsOn}::date,
            ends_on = ${endsOn}::date,
            row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${dutyOrderId}::uuid
          AND row_version = ${stored.row_version}
        RETURNING id
      `) as { id: string }[];

      if (rows.length === 0) {
        return 0;
      }

      if (input.destinations) {
        let sortNo = 0;

        for (const destination of input.destinations) {
          sortNo += 1;
          await insertDestination(sp, ctx, dutyOrderId, sortNo, destination);
        }
      }

      if (input.members) {
        const existing = (await sp`
          SELECT m.id, m.employment_id
          FROM awcms_ssk_duty_order_members m
          WHERE m.tenant_id = ${ctx.tenantId} AND m.duty_order_id = ${dutyOrderId}::uuid
        `) as ExistingMember[];
        const wanted = new Set(
          input.members.map((member) => member.employmentId)
        );

        for (const member of existing) {
          if (!wanted.has(member.employment_id)) {
            await sp`
              DELETE FROM awcms_ssk_duty_order_members
              WHERE tenant_id = ${ctx.tenantId} AND id = ${member.id}::uuid
            `;
          }
        }

        // One lead at most: clear the mark before it is set on another row.
        await sp`
          UPDATE awcms_ssk_duty_order_members
          SET is_lead = false
          WHERE tenant_id = ${ctx.tenantId} AND duty_order_id = ${dutyOrderId}::uuid
            AND is_lead
        `;

        let sortNo = 0;

        for (const member of input.members) {
          sortNo += 1;
          const current = existing.find(
            (row) => row.employment_id === member.employmentId
          );

          if (current) {
            await sp`
              UPDATE awcms_ssk_duty_order_members
              SET is_lead = ${member.isLead}, sort_no = ${sortNo}
              WHERE tenant_id = ${ctx.tenantId} AND id = ${current.id}::uuid
            `;
          } else {
            await sp`
              INSERT INTO awcms_ssk_duty_order_members (
                tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_by
              )
              VALUES (
                ${ctx.tenantId}, ${dutyOrderId}::uuid, ${member.employmentId}::uuid,
                ${member.isLead}, ${sortNo}, ${ctx.actorId}::uuid
              )
            `;
          }
        }
      }

      return rows.length;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyDraftError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "STATE_CONFLICT":
        return { outcome: "state_conflict" };
      case "DESTINATION_OUT_OF_RANGE":
        return {
          outcome: "invalid",
          fields: [
            { field: "destinations", message: DUTY_MESSAGES.outsideRange }
          ]
        };
      case "MEMBER_NOT_ACTIVE":
        return {
          outcome: "invalid",
          fields: [{ field: "members", message: DUTY_MESSAGES.memberNotFound }]
        };
      case "MEMBER_HAS_COST":
        return {
          outcome: "invalid",
          fields: [{ field: "members", message: DUTY_MESSAGES.memberHasCost }]
        };
      default:
        return { outcome: "scope_denied" };
    }
  }

  if (updated === 0) {
    return { outcome: "stale" };
  }

  const dutyOrder = await getDutyOrder(tx, ctx, dutyOrderId);

  return dutyOrder ? { outcome: "ok", dutyOrder } : { outcome: "not_found" };
}

async function insertDestination(
  sp: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  sortNo: number,
  destination: DestinationInput
): Promise<void> {
  await sp`
    INSERT INTO awcms_ssk_duty_order_destinations (
      tenant_id, duty_order_id, sort_no, place_text, region_code,
      arrive_on, leave_on, created_by
    )
    VALUES (
      ${ctx.tenantId}, ${dutyOrderId}::uuid, ${sortNo}, ${destination.placeText},
      ${destination.regionCode}, ${destination.arriveOn}::date,
      ${destination.leaveOn}::date, ${ctx.actorId}::uuid
    )
  `;
}

// --- costs --------------------------------------------------------------------------------

export type CostsView = {
  lines: CostLineView[];
  total: string;
  departFrom: string | null;
  transportMode: string | null;
  rowVersion: number;
};

/** The cost lines of an order in the scope of the caller's cost permission, or `null`. */
export async function readCosts(
  tx: Bun.SQL,
  ctx: SskActorContext,
  dutyOrderId: string
): Promise<CostsView | null> {
  const orders = (await tx`
    SELECT d.depart_from, d.transport_mode, d.row_version
    FROM awcms_ssk_duty_orders d
    WHERE d.tenant_id = ${ctx.tenantId} AND d.id = ${dutyOrderId}::uuid
      AND ${scopePredicate(tx, ctx)}
  `) as {
    depart_from: string | null;
    transport_mode: string | null;
    row_version: number;
  }[];
  const order = orders[0];

  if (!order) {
    return null;
  }

  const { lines, total } = await readCostLines(tx, ctx.tenantId, dutyOrderId);

  return {
    lines,
    total,
    departFrom: order.depart_from,
    transportMode: order.transport_mode,
    rowVersion: Number(order.row_version)
  };
}

export type ReplaceCostsOutcome =
  | { outcome: "ok"; costs: CostsView }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "state_conflict" }
  | { outcome: "scope_denied" }
  | { outcome: "invalid"; fields: FieldError[] };

export async function replaceCosts(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  input: CostsWriteInput
): Promise<ReplaceCostsOutcome> {
  const stored = await lockOrder(tx, ctx, dutyOrderId);

  if (!stored) {
    return { outcome: "not_found" };
  }

  if (stored.row_version !== input.rowVersion) {
    return { outcome: "stale" };
  }

  if (stored.status !== "draft" && stored.status !== "returned") {
    return { outcome: "state_conflict" };
  }

  if (stored.created_by !== ctx.actorId) {
    return { outcome: "scope_denied" };
  }

  const members = (await tx`
    SELECT m.id FROM awcms_ssk_duty_order_members m
    WHERE m.tenant_id = ${ctx.tenantId} AND m.duty_order_id = ${dutyOrderId}::uuid
  `) as { id: string }[];
  const memberIds = new Set(members.map((member) => member.id));
  const fields: FieldError[] = [];

  input.lines.forEach((line, index) => {
    if (line.memberId !== null && !memberIds.has(line.memberId)) {
      fields.push({
        field: `lines.${index}.memberId`,
        message: DUTY_MESSAGES.lineMember
      });
    }
  });
  fields.push(...(await findUnlistedCodes(tx, ctx.tenantId, input.lines)));

  if (fields.length > 0) {
    return { outcome: "invalid", fields };
  }

  const hasCost = input.lines.some((line) => line.amountCents > 0n);
  let failure: DraftDbFailure | null = null;
  let updated = 0;

  try {
    updated = await tx.savepoint(async (sp) => {
      await sp`
        DELETE FROM awcms_ssk_duty_order_cost_lines
        WHERE tenant_id = ${ctx.tenantId} AND duty_order_id = ${dutyOrderId}::uuid
      `;

      let lineNo = 0;

      for (const line of input.lines) {
        lineNo += 1;
        await sp`
          INSERT INTO awcms_ssk_duty_order_cost_lines (
            tenant_id, duty_order_id, line_no, member_id, component,
            funding_source, account_code, quantity, unit_label, unit_price,
            created_by
          )
          VALUES (
            ${ctx.tenantId}, ${dutyOrderId}::uuid, ${lineNo},
            ${line.memberId}::uuid, ${line.component}, ${line.fundingSource},
            ${line.accountCode}, ${line.quantity}::numeric, ${line.unitLabel},
            ${line.unitPrice}::numeric, ${ctx.actorId}::uuid
          )
        `;
      }

      const rows = (await sp`
        UPDATE awcms_ssk_duty_orders
        SET depart_from = ${input.departFrom},
            transport_mode = ${input.transportMode},
            has_cost = ${hasCost},
            row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${dutyOrderId}::uuid
          AND row_version = ${stored.row_version}
        RETURNING id
      `) as { id: string }[];

      return rows.length;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyDraftError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure?.kind === "BUDGET_CODE_NOT_LISTED") {
    // The entry was deactivated after the check above; look again to name the line.
    return {
      outcome: "invalid",
      fields: await findUnlistedCodes(tx, ctx.tenantId, input.lines)
    };
  }

  if (failure) {
    return failure.kind === "STATE_CONFLICT"
      ? { outcome: "state_conflict" }
      : { outcome: "scope_denied" };
  }

  if (updated === 0) {
    return { outcome: "stale" };
  }

  const costs = await readCosts(tx, ctx, dutyOrderId);

  if (!costs) {
    return { outcome: "not_found" };
  }

  // The amount of every line and the total are computed twice, here and by the
  // database; they must agree (ALG-006). A mismatch rolls the request back.
  if (
    costs.total !== moneyText(input.totalCents) ||
    costs.lines.some(
      (line, index) => centsOf(line.amount) !== input.lines[index]!.amountCents
    )
  ) {
    throw new Error(
      "ssk: the computed cost amounts disagree with the database"
    );
  }

  return { outcome: "ok", costs };
}

// --- conflicts ----------------------------------------------------------------------------

export type ConflictView = {
  employmentId: string;
  name: string;
  otherTrackingCode: string;
  overlapFrom: string;
  overlapTo: string;
  severity: "block" | "warn";
};

type ConflictRow = {
  employment_id: string;
  tracking_code: string;
  starts_on: string;
  ends_on: string;
  has_cost: boolean;
};

/**
 * ALG-005: the other submitted duty orders that share a day with these executors.
 * The database function reads orders outside the caller's scope on purpose (a
 * conflict is a conflict whoever wrote the other letter) and returns only the
 * tracking code, the days and the cost flag.
 */
export async function findAssignmentConflicts(
  tx: Bun.SQL,
  tenantId: string,
  input: {
    employmentIds: readonly string[];
    startsOn: string;
    endsOn: string;
    hasCost: boolean;
    ignoreDutyOrderId: string | null;
  }
): Promise<ConflictView[]> {
  if (input.employmentIds.length === 0) {
    return [];
  }

  const rows = (await tx`
    SELECT c.r_employment_id AS employment_id, c.r_tracking_code AS tracking_code,
           to_char(c.r_starts_on, 'YYYY-MM-DD') AS starts_on,
           to_char(c.r_ends_on, 'YYYY-MM-DD') AS ends_on,
           c.r_has_cost AS has_cost
    FROM awcms_ssk_conflicting_assignments(
      ${tenantId}::uuid, ${input.employmentIds as string[]}::uuid[],
      ${input.startsOn}::date, ${input.endsOn}::date,
      ${input.ignoreDutyOrderId}::uuid
    ) c
  `) as ConflictRow[];

  if (rows.length === 0) {
    return [];
  }

  const names = (await tx`
    SELECT e.id, p.display_name AS name
    FROM awcms_hr_employments e
    JOIN awcms_profiles p ON p.tenant_id = e.tenant_id AND p.id = e.profile_id
    WHERE e.tenant_id = ${tenantId}
      AND e.id = ANY (${[...new Set(rows.map((row) => row.employment_id))]}::uuid[])
  `) as { id: string; name: string }[];
  const nameOf = new Map(names.map((row) => [row.id, row.name]));

  return rows.map((row) => ({
    employmentId: row.employment_id,
    name: nameOf.get(row.employment_id) ?? "-",
    otherTrackingCode: row.tracking_code,
    overlapFrom:
      row.starts_on > input.startsOn ? row.starts_on : input.startsOn,
    overlapTo: row.ends_on < input.endsOn ? row.ends_on : input.endsOn,
    severity: input.hasCost && row.has_cost ? "block" : "warn"
  }));
}

export async function checkConflicts(
  tx: Bun.SQL,
  ctx: SskActorContext,
  input: ConflictCheckInput
): Promise<ConflictView[]> {
  return findAssignmentConflicts(tx, ctx.tenantId, input);
}

// --- submission ---------------------------------------------------------------------------

export type SubmissionView = {
  status: "in_review";
  round: number;
  contentSha256: string;
  steps: ApprovalStepView[];
  warnings: ConflictView[];
};

export type SubmitOutcome =
  | { outcome: "ok"; submission: SubmissionView }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "state_conflict" }
  | { outcome: "scope_denied" }
  | { outcome: "invalid"; fields: FieldError[] }
  | { outcome: "member_conflict"; trackingCodes: string[] }
  | { outcome: "policy_not_published" }
  | { outcome: "no_eligible_approver"; stepNo: number; roleKey: string };

/**
 * The content a round freezes (ALG-002, REQ-007): the order, the executors with
 * the name, the employee number, the rank and the position valid today, the
 * destinations and the cost lines. The round keeps it, so a later change of a
 * person's position does not change a letter that was already reviewed.
 */
async function buildSnapshot(
  tx: Bun.SQL,
  ctx: SskActorContext,
  stored: StoredOrder
): Promise<CanonicalValue> {
  const members = await readMemberFacts(tx, ctx.tenantId, stored.id);
  const destinations = await readDestinations(tx, ctx.tenantId, stored.id);
  const costs = await readCostLines(tx, ctx.tenantId, stored.id);
  const sortOf = new Map(members.map((member) => [member.id, member.sortNo]));

  return {
    v: 1,
    order: {
      trackingCode: stored.tracking_code,
      unit: {
        id: stored.unit_id,
        name: stored.unit_name,
        orgLevel: stored.org_level,
        letterCode: stored.letter_code
      },
      agendaId: stored.agenda_id,
      agendaSnapshot: (stored.agenda_snapshot ?? null) as CanonicalValue,
      title: stored.title,
      taskText: stored.task_text,
      basisText: stored.basis_text,
      startsOn: stored.starts_on,
      endsOn: stored.ends_on,
      departFrom: stored.depart_from,
      transportMode: stored.transport_mode,
      hasCost: stored.has_cost
    },
    members: members.map((member) => ({
      sortNo: member.sortNo,
      employmentId: member.employmentId,
      name: member.name,
      employeeNumber: member.employeeNumber,
      rankGrade: member.rankGrade,
      positionTitle: member.positionTitle,
      travelClass: member.travelClass,
      unitName: member.unitName,
      institutionName: member.institutionName,
      isLead: member.isLead
    })),
    destinations: destinations.map((destination, index) => ({
      sortNo: index + 1,
      placeText: destination.placeText,
      regionCode: destination.regionCode,
      arriveOn: destination.arriveOn,
      leaveOn: destination.leaveOn
    })),
    costs: {
      lines: costs.lines.map((line, index) => ({
        lineNo: index + 1,
        memberSortNo: line.memberId
          ? (sortOf.get(line.memberId) ?? null)
          : null,
        component: line.component,
        fundingSource: line.fundingSource,
        accountCode: line.accountCode,
        quantity: line.quantity,
        unitLabel: line.unitLabel,
        unitPrice: line.unitPrice,
        amount: line.amount
      })),
      total: costs.total
    }
  };
}

/**
 * Submits a draft or a returned duty order: checks it is complete, takes the
 * executors' locks, refuses a blocking conflict, pins the approval flow in force
 * today, writes ONE round holding the snapshot and its SHA-256, and moves the
 * order to `in_review`. The steps of the round are formed by the approval slice
 * (ALG-003); the answer carries none.
 */
export async function submitDutyOrder(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  rowVersion: number
): Promise<SubmitOutcome> {
  const stored = await lockOrder(tx, ctx, dutyOrderId);

  if (!stored) {
    return { outcome: "not_found" };
  }

  if (stored.row_version !== rowVersion) {
    return { outcome: "stale" };
  }

  if (stored.status !== "draft" && stored.status !== "returned") {
    return { outcome: "state_conflict" };
  }

  if (stored.created_by !== ctx.actorId) {
    return { outcome: "scope_denied" };
  }

  const members = await readMemberFacts(tx, ctx.tenantId, dutyOrderId);
  const destinations = await readDestinations(tx, ctx.tenantId, dutyOrderId);
  const gaps = submissionGaps({
    agendaId: stored.agenda_id,
    title: stored.title,
    taskText: stored.task_text,
    basisText: stored.basis_text,
    members: members.length,
    destinations: destinations.length,
    hasCost: stored.has_cost,
    departFrom: stored.depart_from,
    transportMode: stored.transport_mode
  });

  // REQ-007: the executors are read at the moment of the submission; one who has
  // left the service since the draft was written is refused here.
  if (members.length > 0) {
    const active = (await tx`
      SELECT e.id FROM awcms_hr_employments e
      WHERE e.tenant_id = ${ctx.tenantId}
        AND e.id = ANY (${members.map((member) => member.employmentId)}::uuid[])
        AND ${tx.unsafe(EMPLOYED_TODAY)}
    `) as { id: string }[];
    const activeIds = new Set(active.map((row) => row.id));

    members.forEach((member, index) => {
      if (!activeIds.has(member.employmentId)) {
        gaps.push({
          field: `members.${index}.employmentId`,
          message: DUTY_MESSAGES.memberNotFound
        });
      }
    });
  }

  // REQ-079: an entry of the shared list may have been deactivated since the costs were
  // saved.
  const { lines } = await readCostLines(tx, ctx.tenantId, dutyOrderId);

  gaps.push(...(await findUnlistedCodes(tx, ctx.tenantId, lines)));

  if (gaps.length > 0) {
    return { outcome: "invalid", fields: gaps };
  }

  // ALG-005 concurrency: the executors are locked in id order BEFORE the check, so
  // two submissions made together do not both pass.
  await tx`SELECT awcms_ssk_lock_assignees(${dutyOrderId}::uuid)`;

  const conflicts = await findAssignmentConflicts(tx, ctx.tenantId, {
    employmentIds: members.map((member) => member.employmentId),
    startsOn: stored.starts_on,
    endsOn: stored.ends_on,
    hasCost: stored.has_cost,
    ignoreDutyOrderId: dutyOrderId
  });
  const blocking = conflicts.filter(
    (conflict) => conflict.severity === "block"
  );

  if (blocking.length > 0) {
    return {
      outcome: "member_conflict",
      trackingCodes: [
        ...new Set(blocking.map((c) => c.otherTrackingCode))
      ].sort()
    };
  }

  const policy = await resolveEffectivePolicy(
    tx,
    ctx.tenantId,
    stored.org_level,
    await todayInJakarta(tx)
  );

  if (!policy) {
    return { outcome: "policy_not_published" };
  }

  const snapshot = await buildSnapshot(tx, ctx, stored);
  // The fingerprint is the one of the FULL snapshot; the round stores it in three
  // pieces (`sql/9015`) so that no reader of the round sees an employee number or an
  // amount that the permissions refuse (REQ-034, REQ-035).
  const hash = contentSha256(snapshot);
  const parts = splitSnapshot(snapshot);
  const round = stored.current_round + 1;
  const changed = await changedSectionsSincePrevious(tx, ctx, stored, parts);
  let failure: DraftDbFailure | null = null;
  let updated = 0;

  try {
    updated = await tx.savepoint(async (sp) => {
      const inserted = (await sp`
        INSERT INTO awcms_ssk_duty_order_rounds (
          tenant_id, duty_order_id, round_no, policy_id, snapshot,
          content_sha256, changed_sections, created_by
        )
        VALUES (
          ${ctx.tenantId}, ${dutyOrderId}::uuid, ${round}, ${policy.id}::uuid,
          ${parts.masked}::jsonb, ${hash}, ${changed}::text[],
          ${ctx.actorId}::uuid
        )
        RETURNING id
      `) as { id: string }[];
      const roundId = inserted[0]!.id;

      await sp`
        INSERT INTO awcms_ssk_duty_order_round_parts (
          tenant_id, round_id, duty_order_id, part_kind, content, created_by
        )
        VALUES
          (${ctx.tenantId}, ${roundId}::uuid, ${dutyOrderId}::uuid,
           'identities', ${identitiesWithBudgetCodes(parts)}::jsonb,
           ${ctx.actorId}::uuid),
          (${ctx.tenantId}, ${roundId}::uuid, ${dutyOrderId}::uuid,
           'costs', ${parts.costs}::jsonb, ${ctx.actorId}::uuid)
      `;

      const rows = (await sp`
        UPDATE awcms_ssk_duty_orders
        SET status = 'in_review', current_round = ${round},
            row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${dutyOrderId}::uuid
          AND row_version = ${stored.row_version}
        RETURNING id
      `) as { id: string }[];

      return rows.length;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyDraftError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "MEMBER_CONFLICT":
        return {
          outcome: "member_conflict",
          trackingCodes: failure.trackingCodes
        };
      case "INCOMPLETE":
        return {
          outcome: "invalid",
          fields: [{ field: "body", message: "ST belum lengkap." }]
        };
      case "STATE_CONFLICT":
        return { outcome: "state_conflict" };
      case "POLICY_NOT_PUBLISHED":
        return { outcome: "policy_not_published" };
      case "NO_ELIGIBLE_APPROVER":
        return {
          outcome: "no_eligible_approver",
          stepNo: failure.stepNo,
          roleKey: failure.roleKey
        };
      default:
        return { outcome: "scope_denied" };
    }
  }

  if (updated === 0) {
    return { outcome: "stale" };
  }

  return {
    outcome: "ok",
    submission: {
      status: "in_review",
      round,
      contentSha256: hash,
      steps: await readRoundSteps(tx, ctx, dutyOrderId, round),
      warnings: conflicts.map((conflict) => ({
        ...conflict,
        severity: "warn" as const
      }))
    }
  };
}

/**
 * The sections that differ from the previous round, read from what the creator of
 * a resubmission may read: the masked snapshot and the costs part (the submission
 * runs with a cost permission). Nothing is compared for the first round.
 */
async function changedSectionsSincePrevious(
  tx: Bun.SQL,
  ctx: SskActorContext,
  stored: StoredOrder,
  next: { masked: CanonicalValue; costs: CanonicalValue }
): Promise<string[]> {
  if (stored.current_round < 1) {
    return [];
  }

  const rows = (await tx`
    SELECT r.snapshot,
           (SELECT p.content FROM awcms_ssk_duty_order_round_parts p
             WHERE p.tenant_id = r.tenant_id AND p.round_id = r.id
               AND p.part_kind = 'costs') AS costs
    FROM awcms_ssk_duty_order_rounds r
    WHERE r.tenant_id = ${ctx.tenantId} AND r.duty_order_id = ${stored.id}::uuid
      AND r.round_no = ${stored.current_round}
  `) as { snapshot: CanonicalValue; costs: CanonicalValue | null }[];
  const previous = rows[0];

  if (!previous) {
    return [];
  }

  return changedSections(
    {
      masked: previous.snapshot,
      costs: previous.costs ?? { lines: [], total: "0.00" }
    },
    next
  );
}

// --- cancellation -------------------------------------------------------------------------

export type CancelOutcome =
  | { outcome: "ok"; dutyOrder: DutyOrder }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "state_conflict"; issued: boolean }
  | { outcome: "scope_denied" }
  | { outcome: "reason_required" };

/** The statuses a duty order is cancelled from (ALG-002); an issued one is revoked, never cancelled. */
const CANCELLABLE_STATUSES = ["draft", "in_review", "returned", "approved"];

/**
 * Cancels a duty order that has not been issued (REQ-012, TST-012). Only the creator
 * cancels, with a reason of ten characters or more; the order stays readable. The
 * state machine of `sql/9016` repeats every rule, and closes the steps that were
 * still waiting or open in the same statement chain.
 */
export async function cancelDutyOrder(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  dutyOrderId: string,
  rowVersion: number,
  reason: string
): Promise<CancelOutcome> {
  const stored = await lockOrder(tx, ctx, dutyOrderId);

  if (!stored) {
    return { outcome: "not_found" };
  }

  if (stored.created_by !== ctx.actorId) {
    return { outcome: "scope_denied" };
  }

  if (!CANCELLABLE_STATUSES.includes(stored.status)) {
    return {
      outcome: "state_conflict",
      issued: ["issued", "signed"].includes(stored.status)
    };
  }

  if (stored.row_version !== rowVersion) {
    return { outcome: "stale" };
  }

  if (reason.trim().length < 10 || reason.trim().length > 1000) {
    return { outcome: "reason_required" };
  }

  let failure: DraftDbFailure | null = null;
  let updated = 0;

  try {
    updated = await tx.savepoint(async (sp) => {
      const rows = (await sp`
        UPDATE awcms_ssk_duty_orders
        SET status = 'cancelled', cancel_reason = ${reason.trim()},
            cancelled_at = now(), cancelled_by = ${ctx.actorId}::uuid,
            row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${dutyOrderId}::uuid
          AND row_version = ${stored.row_version}
        RETURNING id
      `) as { id: string }[];

      return rows.length;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyDraftError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "REASON_REQUIRED":
        return { outcome: "reason_required" };
      case "STATE_CONFLICT":
        return { outcome: "state_conflict", issued: false };
      default:
        return { outcome: "scope_denied" };
    }
  }

  if (updated === 0) {
    return { outcome: "stale" };
  }

  const dutyOrder = await getDutyOrder(tx, ctx, dutyOrderId);

  return dutyOrder ? { outcome: "ok", dutyOrder } : { outcome: "not_found" };
}
