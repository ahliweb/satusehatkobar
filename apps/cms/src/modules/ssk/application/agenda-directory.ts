/**
 * Agendas and their state machine (REQ-001 to REQ-004, ALG-001): the list and the
 * reading of one agenda, the draft, and the five moves (propose, confirm, return,
 * cancel, update).
 *
 * Two layers decide every move, and they agree:
 *   - this file checks the rule first, so the caller gets the contract's error code
 *     with the right words (the creator who is also an officer is told it is a
 *     self decision, not that the row was refused);
 *   - the database guard of `sql/9010` repeats it for every role that can reach the
 *     table, and writes the append-only event of every change of status itself.
 * A refusal the database raises after this file allowed the move (a race: the
 * officer's term ended in between) is classified from its tag and answered the
 * same way.
 *
 * Reads are narrowed to the scope of the caller's permission with an explicit
 * predicate (the API's own copy of the rule); row level security is the second.
 * Every agenda says what its reader may do with it (`mayDecide`,
 * `mayCreateDutyOrder`) and whether its unit is still active (`unitActive`), so that a
 * screen offers what the server accepts.
 */
import {
  encodeKeysetCursor,
  utcMicrosecondTextSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import type {
  AgendaListFilters,
  AgendaStatus,
  AgendaWriteInput
} from "../domain/agenda-validation";
import type { SskVisibility } from "../domain/scope";
import { likePattern } from "./master-data-support";
import { reachOf, type SskActorContext } from "./ssk-actor-context";

/** The words of the last return, or of the cancellation, and which side gave them. */
export type AgendaReasonView = {
  reason: string;
  givenBy: "creator" | "officer";
  at: string;
};

export type AgendaView = {
  id: string;
  unit: { id: string; name: string; orgLevel: string; letterCode: string };
  title: string;
  description: string | null;
  startsAt: string;
  endsAt: string;
  locationText: string;
  regionCode: string | null;
  status: AgendaStatus;
  statusSince: string;
  lastReason: AgendaReasonView | null;
  activeDutyOrders: number;
  createdByMe: boolean;
  /** The caller decides on the agendas of this unit; its creator still does not confirm it. */
  mayDecide: boolean;
  /** The caller creates duty orders for this unit; the agenda still has to be confirmed. */
  mayCreateDutyOrder: boolean;
  /** `false`: the unit was closed since, and takes no new duty order from anybody. */
  unitActive: boolean;
  rowVersion: number;
};

type AgendaRow = {
  id: string;
  unit_id: string;
  unit_name: string;
  org_level: string;
  letter_code: string;
  title: string;
  description: string | null;
  starts_at: Date | string;
  ends_at: Date | string;
  location_text: string;
  region_code: string | null;
  status: AgendaStatus;
  status_since: Date | string;
  row_version: number;
  created_by: string;
  may_decide: boolean;
  may_create_duty_order: boolean;
  unit_active: boolean;
  active_orders: number | string;
  last_reason: string | null;
  last_reason_at: Date | string | null;
  last_reason_by: string | null;
  page_cursor?: string;
};

function instant(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value))
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
}

function toView(row: AgendaRow, actorId: string): AgendaView {
  return {
    id: row.id,
    unit: {
      id: row.unit_id,
      name: row.unit_name,
      orgLevel: row.org_level,
      letterCode: row.letter_code
    },
    title: row.title,
    description: row.description,
    startsAt: instant(row.starts_at),
    endsAt: instant(row.ends_at),
    locationText: row.location_text,
    regionCode: row.region_code,
    status: row.status,
    statusSince: instant(row.status_since),
    lastReason:
      row.last_reason !== null && row.last_reason_at !== null
        ? {
            reason: row.last_reason,
            // Only the creator and an officer of the unit can give one (`sql/9010`).
            givenBy:
              row.last_reason_by === row.created_by ? "creator" : "officer",
            at: instant(row.last_reason_at)
          }
        : null,
    activeDutyOrders: Number(row.active_orders),
    createdByMe: row.created_by === actorId,
    mayDecide: row.may_decide,
    mayCreateDutyOrder: row.may_create_duty_order,
    unitActive: row.unit_active,
    rowVersion: Number(row.row_version)
  };
}

function agendaColumns(tx: Bun.SQL, ctx: SskActorContext) {
  return tx`
    a.id, a.unit_id, o.office_name AS unit_name, u.org_level, u.letter_code,
    a.title, a.description, a.starts_at, a.ends_at, a.location_text,
    a.region_code, a.status, ev.status_since, a.row_version, a.created_by,
    ${decidedByCaller(tx, ctx)} AS may_decide,
    ${agendaScope(tx, ctx, reachOf(ctx, "ssk.duty_orders.create"))} AS may_create_duty_order,
    (u.status = 'active') AS unit_active,
    cardinality(awcms_ssk_agenda_active_order_codes(a.id)) AS active_orders,
    r.reason AS last_reason, r.created_at AS last_reason_at,
    r.created_by AS last_reason_by
  `;
}

/**
 * An agenda with its unit (`u`, `o`), the last reason somebody gave (`r`) and the moment it
 * came into its present status (`ev`): the history has one event per change of status, and
 * none for a change of the text (`sql/9010`).
 */
function agendaFrom(tx: Bun.SQL) {
  return tx`
    awcms_ssk_agendas a
    JOIN awcms_ssk_units u ON u.tenant_id = a.tenant_id AND u.id = a.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN LATERAL (
      SELECT e.reason, e.created_at, e.created_by
      FROM awcms_ssk_agenda_events e
      WHERE e.tenant_id = a.tenant_id AND e.agenda_id = a.id
        AND e.reason IS NOT NULL
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT 1
    ) r ON true
    CROSS JOIN LATERAL (
      SELECT coalesce(max(e.created_at), a.created_at) AS status_since
      FROM awcms_ssk_agenda_events e
      WHERE e.tenant_id = a.tenant_id AND e.agenda_id = a.id
    ) ev
  `;
}

/**
 * The scope of the caller's permission as a predicate on `a` (the policy of `sql/9002`,
 * repeated), or that of another permission of the caller.
 */
function agendaScope(
  tx: Bun.SQL,
  ctx: SskActorContext,
  reach: SskVisibility = ctx.visibility
) {
  return tx`(
    ${reach.all}::boolean
    OR a.unit_id = ANY (${reach.unitIds as string[]}::uuid[])
    OR (${reach.own}::boolean AND a.created_by = ${ctx.actorId}::uuid)
  )`;
}

/**
 * The agendas of the units on which the caller decides: an office there now, within the reach
 * of `ssk.agendas.approve`. `moveAgenda` asks the same of whoever confirms, returns or, without
 * being its creator, cancels one.
 */
function decidedByCaller(tx: Bun.SQL, ctx: SskActorContext) {
  return tx`(
    ${agendaScope(tx, ctx, reachOf(ctx, "ssk.agendas.approve"))}
    AND awcms_ssk_is_unit_officer(a.tenant_id, a.unit_id, ${ctx.actorId}::uuid)
  )`;
}

/**
 * The agendas on which the caller has the next move (REQ-082): a proposal, for the office
 * holders of its unit but not for the one who wrote it (SOD-07), and a draft that was sent
 * back, for its creator. A draft carries a reason only when it was sent back.
 */
function awaitsCaller(tx: Bun.SQL, ctx: SskActorContext) {
  return tx`(
    (a.status = 'proposed'
      AND a.created_by <> ${ctx.actorId}::uuid
      AND ${decidedByCaller(tx, ctx)})
    OR (a.status = 'draft'
      AND r.reason IS NOT NULL
      AND a.created_by = ${ctx.actorId}::uuid
      AND ${agendaScope(tx, ctx, reachOf(ctx, "ssk.agendas.update"))})
  )`;
}

/**
 * The agendas in the caller's scope, in start order. With `awaitingMe` only those that wait
 * for the caller, the longest wait first.
 */
export async function listAgendas(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: AgendaListFilters & { search: string | null; limit: number },
  cursor: KeysetCursor | null
): Promise<{ items: AgendaView[]; nextCursor: string | null }> {
  const searchLike = filters.search ? likePattern(filters.search) : null;
  // A day is a WIB calendar day; the period reaches from the start of `from` to the
  // end of `to`, and an agenda belongs to it when it overlaps the period.
  const from = filters.from;
  const to = filters.to;
  const awaitingMe = filters.awaitingMe ?? false;
  const orderedBy = awaitingMe ? "ev.status_since" : "a.starts_at";
  const cursorAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;

  const rows = (await tx`
    SELECT ${agendaColumns(tx, ctx)},
           ${tx.unsafe(utcMicrosecondTextSql(orderedBy))} AS page_cursor
    FROM ${agendaFrom(tx)}
    WHERE a.tenant_id = ${ctx.tenantId}
      AND ${agendaScope(tx, ctx)}
      AND (${filters.status}::text IS NULL OR a.status = ${filters.status}::text)
      AND (${from}::date IS NULL
           OR a.ends_at >= (${from}::date)::timestamp AT TIME ZONE 'Asia/Jakarta')
      AND (${to}::date IS NULL
           OR a.starts_at < (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
      AND (${searchLike}::text IS NULL
           OR a.title ILIKE ${searchLike}::text ESCAPE '\\'
           OR a.location_text ILIKE ${searchLike}::text ESCAPE '\\')
      AND (NOT ${awaitingMe}::boolean OR ${awaitsCaller(tx, ctx)})
      AND (${cursorAt}::timestamptz IS NULL
           OR (${tx.unsafe(orderedBy)}, a.id) > (${cursorAt}::timestamptz, ${cursorId}::uuid))
    ORDER BY ${tx.unsafe(orderedBy)} ASC, a.id ASC
    LIMIT ${filters.limit + 1}
  `) as AgendaRow[];

  const page = rows.slice(0, filters.limit);
  const last = page[page.length - 1];

  return {
    items: page.map((row) => toView(row, ctx.actorId)),
    nextCursor:
      rows.length > filters.limit && last?.page_cursor
        ? encodeKeysetCursor(last.page_cursor, last.id)
        : null
  };
}

/** One agenda in the caller's scope, or `null` (an agenda out of scope answers like one that does not exist, THR-001). */
export async function getAgendaInScope(
  tx: Bun.SQL,
  ctx: SskActorContext,
  agendaId: string
): Promise<AgendaView | null> {
  const rows = (await tx`
    SELECT ${agendaColumns(tx, ctx)}
    FROM ${agendaFrom(tx)}
    WHERE a.tenant_id = ${ctx.tenantId} AND a.id = ${agendaId}::uuid
      AND ${agendaScope(tx, ctx)}
  `) as AgendaRow[];

  return rows[0] ? toView(rows[0], ctx.actorId) : null;
}

/** One agenda with no scope filter: for the row a write just made, or an id the caller already proved. */
export async function readAgenda(
  tx: Bun.SQL,
  ctx: SskActorContext,
  agendaId: string
): Promise<AgendaView | null> {
  const rows = (await tx`
    SELECT ${agendaColumns(tx, ctx)}
    FROM ${agendaFrom(tx)}
    WHERE a.tenant_id = ${ctx.tenantId} AND a.id = ${agendaId}::uuid
  `) as AgendaRow[];

  return rows[0] ? toView(rows[0], ctx.actorId) : null;
}

// --- database refusals ----------------------------------------------------------------

/** What a refusal of the agenda guards of `sql/9010` means for the caller. */
export type AgendaDbFailure =
  | { kind: "SELF_DECISION" }
  | { kind: "NOT_OFFICE_HOLDER" }
  | { kind: "ACTIVE_ORDERS"; trackingCodes: string[] }
  | { kind: "STATE_CONFLICT" }
  | { kind: "FORBIDDEN" }
  | { kind: "REASON_REQUIRED" }
  | { kind: "REQUIRED_FIELDS" }
  | { kind: "UNIT_INACTIVE" }
  | { kind: "SCOPE_DENIED" };

type PgErrorShape = {
  errno?: string | number;
  message?: string;
  detail?: string;
  constraint?: string;
};

/**
 * Reads a PostgreSQL error raised by the agenda guards and constraints. `null` for
 * any other error, which the caller rethrows. Call it on an error caught around a
 * SAVEPOINT, so the transaction is still usable.
 */
export function classifyAgendaError(error: unknown): AgendaDbFailure | null {
  if (!(error instanceof Bun.SQL.PostgresError)) {
    return null;
  }

  const pg = error as unknown as PgErrorShape;
  const errno = String(pg.errno ?? "");
  const tag = /\[([A-Z_]+)\]/.exec(pg.message ?? "")?.[1] ?? null;

  switch (tag) {
    case "SELF_DECISION":
      return { kind: "SELF_DECISION" };
    case "NOT_OFFICE_HOLDER":
      return { kind: "NOT_OFFICE_HOLDER" };
    case "AGENDA_HAS_ACTIVE_ORDER":
      return {
        kind: "ACTIVE_ORDERS",
        trackingCodes: (pg.detail ?? "").split(",").filter(Boolean)
      };
    case "INVALID_TRANSITION":
    case "AGENDA_FINAL":
    case "AGENDA_NOT_DRAFT":
    case "NOT_ENDED":
    case "ROW_VERSION":
      return { kind: "STATE_CONFLICT" };
    case "NOT_CREATOR":
    case "CANCEL_NOT_ALLOWED":
    case "NO_ACTOR":
    case "AGENDA_IMMUTABLE":
      return { kind: "FORBIDDEN" };
    case "REASON_REQUIRED":
      return { kind: "REASON_REQUIRED" };
    case "REQUIRED_FIELDS":
      return { kind: "REQUIRED_FIELDS" };
    case "UNIT_INACTIVE":
      return { kind: "UNIT_INACTIVE" };
    default:
      break;
  }

  // A row level security refusal of a write (42501): the scope does not reach the row.
  if (errno === "42501") {
    return { kind: "SCOPE_DENIED" };
  }

  // A unit that does not exist: the foreign key of the first schema.
  if (errno === "23503" && (pg.constraint ?? "").includes("unit")) {
    return { kind: "SCOPE_DENIED" };
  }

  return null;
}

// --- create and update ------------------------------------------------------------------

export type AgendaWriteOutcome =
  | { outcome: "ok"; agenda: AgendaView }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "state_conflict" }
  | { outcome: "unit_inactive" }
  | { outcome: "scope_denied" };

export async function createAgenda(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  input: AgendaWriteInput
): Promise<AgendaWriteOutcome> {
  // The API's own copy of the scope rule: the unit must be one the caller's
  // `ssk.agendas.create` reaches. Row level security is the second copy.
  if (
    !ctx.settings.scopeAll &&
    !ctx.visibility.unitIds.includes(input.unitId)
  ) {
    return { outcome: "scope_denied" };
  }

  let id: string | null = null;
  let failure: AgendaDbFailure | null = null;

  try {
    id = await tx.savepoint(async (sp) => {
      const created = (await sp`
        INSERT INTO awcms_ssk_agendas (
          tenant_id, unit_id, title, description, starts_at, ends_at,
          location_text, region_code, created_by
        )
        VALUES (
          ${ctx.tenantId}, ${input.unitId}::uuid, ${input.title},
          ${input.description}, ${input.startsAt}::timestamptz,
          ${input.endsAt}::timestamptz, ${input.locationText},
          ${input.regionCode}, ${ctx.actorId}::uuid
        )
        RETURNING id
      `) as { id: string }[];

      return created[0]!.id;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyAgendaError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure || !id) {
    return failure?.kind === "UNIT_INACTIVE"
      ? { outcome: "unit_inactive" }
      : { outcome: "scope_denied" };
  }

  const agenda = await readAgenda(tx, ctx, id);

  if (!agenda) {
    throw new Error("ssk: the agenda draft just written cannot be read");
  }

  return { outcome: "ok", agenda };
}

type StoredAgenda = {
  id: string;
  unit_id: string;
  status: AgendaStatus;
  row_version: number;
  created_by: string;
};

/** Reads and locks one agenda in the scope of the actor's context. */
async function lockAgenda(
  tx: Bun.SQL,
  ctx: SskActorContext,
  agendaId: string
): Promise<StoredAgenda | null> {
  const rows = (await tx`
    SELECT a.id, a.unit_id, a.status, a.row_version, a.created_by
    FROM awcms_ssk_agendas a
    WHERE a.tenant_id = ${ctx.tenantId} AND a.id = ${agendaId}::uuid
      AND ${agendaScope(tx, ctx)}
    FOR UPDATE OF a
  `) as StoredAgenda[];

  return rows[0] ?? null;
}

export async function updateAgenda(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  agendaId: string,
  input: AgendaWriteInput
): Promise<AgendaWriteOutcome> {
  const stored = await lockAgenda(tx, ctx, agendaId);

  if (!stored) {
    return { outcome: "not_found" };
  }

  if (stored.row_version !== input.rowVersion) {
    return { outcome: "stale" };
  }

  if (stored.status !== "draft") {
    return { outcome: "state_conflict" };
  }

  if (stored.created_by !== ctx.actorId) {
    return { outcome: "scope_denied" };
  }

  if (input.unitId !== stored.unit_id) {
    // Moving a draft to another unit needs the same reach as writing a new one:
    // the unit must be in the scope of `ssk.agendas.create`. The context of this
    // request carries the scope of `ssk.agendas.update` ("milik"), which names no unit.
    const reach = reachOf(ctx, "ssk.agendas.create");

    if (!reach.all && !reach.unitIds.includes(input.unitId)) {
      return { outcome: "scope_denied" };
    }
  }

  let failure: AgendaDbFailure | null = null;
  let updated = 0;

  try {
    updated = await tx.savepoint(async (sp) => {
      const rows = (await sp`
        UPDATE awcms_ssk_agendas
        SET unit_id = ${input.unitId}::uuid,
            title = ${input.title},
            description = ${input.description},
            starts_at = ${input.startsAt}::timestamptz,
            ends_at = ${input.endsAt}::timestamptz,
            location_text = ${input.locationText},
            region_code = ${input.regionCode},
            row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${agendaId}::uuid
          AND row_version = ${stored.row_version}
        RETURNING id
      `) as { id: string }[];

      return rows.length;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyAgendaError(error);

    if (!failure) {
      throw error;
    }
  }

  if (failure) {
    switch (failure.kind) {
      case "STATE_CONFLICT":
        return { outcome: "state_conflict" };
      case "UNIT_INACTIVE":
        return { outcome: "unit_inactive" };
      default:
        return { outcome: "scope_denied" };
    }
  }

  if (updated === 0) {
    return { outcome: "stale" };
  }

  const agenda = await readAgenda(tx, ctx, agendaId);

  return agenda ? { outcome: "ok", agenda } : { outcome: "not_found" };
}

// --- the moves of the state machine ---------------------------------------------------------

export type AgendaMove = "propose" | "confirm" | "return" | "cancel";

const MOVE_TARGET: Record<AgendaMove, AgendaStatus> = {
  propose: "proposed",
  confirm: "confirmed",
  return: "draft",
  cancel: "cancelled"
};

/** The statuses a move starts from (ALG-001). */
const MOVE_FROM: Record<AgendaMove, readonly AgendaStatus[]> = {
  propose: ["draft"],
  confirm: ["proposed"],
  return: ["proposed"],
  cancel: ["draft", "proposed", "confirmed"]
};

export type AgendaMoveOutcome =
  | { outcome: "ok"; agenda: AgendaView }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "state_conflict" }
  | { outcome: "self_decision" }
  | { outcome: "not_office_holder" }
  | { outcome: "active_orders"; trackingCodes: string[] }
  | { outcome: "reason_required" }
  | { outcome: "forbidden" };

async function isUnitOfficer(
  tx: Bun.SQL,
  tenantId: string,
  unitId: string,
  userId: string
): Promise<boolean> {
  const rows = (await tx`
    SELECT awcms_ssk_is_unit_officer(
      ${tenantId}::uuid, ${unitId}::uuid, ${userId}::uuid
    ) AS officer
  `) as { officer: boolean }[];

  return rows[0]?.officer === true;
}

/**
 * Moves an agenda one step along ALG-001. `reason` is required for a return and a
 * cancellation. The event row of the change is written by the database.
 */
export async function moveAgenda(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  agendaId: string,
  move: AgendaMove,
  rowVersion: number,
  reason: string | null
): Promise<AgendaMoveOutcome> {
  const stored = await lockAgenda(tx, ctx, agendaId);

  if (!stored) {
    return { outcome: "not_found" };
  }

  if (stored.row_version !== rowVersion) {
    return { outcome: "stale" };
  }

  if (!MOVE_FROM[move].includes(stored.status)) {
    return { outcome: "state_conflict" };
  }

  const isCreator = stored.created_by === ctx.actorId;

  if (move === "propose" && !isCreator) {
    return { outcome: "forbidden" };
  }

  if (move === "confirm" && isCreator) {
    // SOD-07: the creator of an agenda does not confirm it.
    return { outcome: "self_decision" };
  }

  if (move === "confirm" || move === "return") {
    if (!(await isUnitOfficer(tx, ctx.tenantId, stored.unit_id, ctx.actorId))) {
      return { outcome: "not_office_holder" };
    }
  }

  if (
    move === "cancel" &&
    !isCreator &&
    !(await isUnitOfficer(tx, ctx.tenantId, stored.unit_id, ctx.actorId))
  ) {
    return { outcome: "forbidden" };
  }

  if ((move === "return" || move === "cancel") && !reason) {
    return { outcome: "reason_required" };
  }

  let failure: AgendaDbFailure | null = null;
  let updated = 0;

  try {
    updated = await tx.savepoint(async (sp) => {
      // The trigger of `sql/9010` reads the reason from this setting, writes the
      // event row, and clears it again.
      await sp`SELECT set_config('ssk.agenda_reason', ${reason ?? ""}, true)`;

      const rows = (await sp`
        UPDATE awcms_ssk_agendas
        SET status = ${MOVE_TARGET[move]},
            row_version = row_version + 1
        WHERE tenant_id = ${ctx.tenantId} AND id = ${agendaId}::uuid
          AND row_version = ${stored.row_version}
        RETURNING id
      `) as { id: string }[];

      return rows.length;
    });
  } catch (error) {
    // tx-swallow-ok: a refusal of the guards is an outcome, not a failure; the
    // savepoint has been rolled back and the transaction is still usable.
    failure = classifyAgendaError(error);

    if (!failure) {
      throw error;
    }

    await tx`SELECT set_config('ssk.agenda_reason', '', true)`;
  }

  if (failure) {
    switch (failure.kind) {
      case "SELF_DECISION":
        return { outcome: "self_decision" };
      case "NOT_OFFICE_HOLDER":
        return { outcome: "not_office_holder" };
      case "ACTIVE_ORDERS":
        return {
          outcome: "active_orders",
          trackingCodes: failure.trackingCodes
        };
      case "STATE_CONFLICT":
        return { outcome: "state_conflict" };
      case "REASON_REQUIRED":
        return { outcome: "reason_required" };
      default:
        return { outcome: "forbidden" };
    }
  }

  if (updated === 0) {
    return { outcome: "stale" };
  }

  const agenda = await readAgenda(tx, ctx, agendaId);

  return agenda ? { outcome: "ok", agenda } : { outcome: "not_found" };
}
