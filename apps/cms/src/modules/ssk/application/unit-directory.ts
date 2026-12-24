/**
 * Reads and writes of the units register (REQ-030, REQ-038, ALG-007).
 *
 * Reads are narrowed to the actor's scope in the query AND by the policy of
 * `sql/9005`; writes are checked by the policy (the scope of the permission the
 * request opened its context with) and by the guard trigger `awcms_ssk_guard_unit_write`.
 * The API runs the hierarchy check first (`domain/unit-hierarchy.ts`), only to
 * answer with the contract's code and the allowed parent kinds.
 */
import {
  encodeKeysetCursor,
  keysetCursorCreatedAtSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import { reachOf, type SskActorContext } from "./ssk-actor-context";
import { likePattern, classifyMasterDataError } from "./master-data-support";
import { checkParentKind } from "../domain/unit-hierarchy";
import type {
  UnitPurpose,
  UnitWriteInput
} from "../domain/master-data-validation";

export type UnitView = {
  id: string;
  officeId: string;
  parentUnitId: string | null;
  name: string;
  unitKind: string;
  orgLevel: string;
  letterCode: string;
  letterheadAddress: string | null;
  letterheadContact: string | null;
  status: "active" | "inactive";
  rowVersion: number;
};

type UnitRow = {
  id: string;
  office_id: string;
  parent_unit_id: string | null;
  name: string;
  unit_kind: string;
  org_level: string;
  letter_code: string;
  letterhead_address: string | null;
  letterhead_contact: string | null;
  status: "active" | "inactive";
  row_version: number;
  created_at_cursor?: string;
};

function toView(row: UnitRow): UnitView {
  return {
    id: row.id,
    officeId: row.office_id,
    parentUnitId: row.parent_unit_id,
    name: row.name,
    unitKind: row.unit_kind,
    orgLevel: row.org_level,
    letterCode: row.letter_code,
    letterheadAddress: row.letterhead_address,
    letterheadContact: row.letterhead_contact,
    status: row.status,
    rowVersion: row.row_version
  };
}

/** The API's copy of the read scope, spliced into each query (alias `u`). */
function unitScopePredicate(tx: Bun.SQL, ctx: SskActorContext) {
  const s = ctx.settings;

  return tx`(
    ${s.scopeAll}::boolean
    OR u.id IN (
      SELECT unnest(string_to_array(nullif(${s.scopeUnits}::text, ''), ',')::uuid[])
    )
  )`;
}

/** The columns every unit read selects; the parent unit is the unit of the parent office. */
function unitColumns(tx: Bun.SQL) {
  return tx`
    u.id, u.office_id, pu.id AS parent_unit_id, o.office_name AS name,
    u.unit_kind, u.org_level, u.letter_code, u.letterhead_address,
    u.letterhead_contact, u.status, u.row_version
  `;
}

function unitFrom(tx: Bun.SQL) {
  return tx`
    awcms_ssk_units u
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN awcms_ssk_units pu
      ON pu.tenant_id = o.tenant_id AND pu.office_id = o.parent_office_id
  `;
}

/** The permission that creates each thing a unit can be offered for. */
const CREATE_PERMISSION: Record<UnitPurpose, string> = {
  agenda: "ssk.agendas.create",
  duty_order: "ssk.duty_orders.create"
};

/**
 * The units a form offers for a new agenda or duty order (ALG-007 step 8): active, and
 * within the reach of the permission that creates it. The server refuses every other one
 * when the form is sent.
 */
function offeredFor(tx: Bun.SQL, ctx: SskActorContext, purpose: UnitPurpose) {
  const reach = reachOf(ctx, CREATE_PERMISSION[purpose]);

  return tx`(
    u.status = 'active'
    AND (${reach.all}::boolean
         OR u.id = ANY (${reach.unitIds as string[]}::uuid[]))
  )`;
}

/** The units in the caller's scope, newest first; with `mayCreate` only those a form offers. */
export async function listUnits(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: {
    search: string | null;
    limit: number;
    mayCreate: UnitPurpose | null;
  },
  cursor: KeysetCursor | null
): Promise<{ items: UnitView[]; nextCursor: string | null }> {
  const searchLike = filters.search ? likePattern(filters.search) : null;
  const cursorCreatedAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;
  const { mayCreate } = filters;

  const rows = (await tx`
    SELECT ${unitColumns(tx)},
           ${tx.unsafe(keysetCursorCreatedAtSql("u"))} AS created_at_cursor
    FROM ${unitFrom(tx)}
    WHERE u.tenant_id = ${ctx.tenantId}
      AND ${unitScopePredicate(tx, ctx)}
      AND ${mayCreate ? offeredFor(tx, ctx, mayCreate) : tx`true`}
      AND (${searchLike}::text IS NULL
           OR o.office_name ILIKE ${searchLike}::text ESCAPE '\\'
           OR u.letter_code ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${cursorCreatedAt}::timestamptz IS NULL
           OR (u.created_at, u.id) < (${cursorCreatedAt}::timestamptz, ${cursorId}::uuid))
    ORDER BY u.created_at DESC, u.id DESC
    LIMIT ${filters.limit + 1}
  `) as UnitRow[];

  const page = rows.slice(0, filters.limit);
  const last = page[page.length - 1];

  return {
    items: page.map(toView),
    nextCursor:
      rows.length > filters.limit && last?.created_at_cursor
        ? encodeKeysetCursor(last.created_at_cursor, last.id)
        : null
  };
}

/** One unit if it is in the actor's read scope, otherwise `null` (the caller answers 404). */
export async function getUnitInScope(
  tx: Bun.SQL,
  ctx: SskActorContext,
  unitId: string
): Promise<UnitView | null> {
  const rows = (await tx`
    SELECT ${unitColumns(tx)}
    FROM ${unitFrom(tx)}
    WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${unitId}::uuid
      AND ${unitScopePredicate(tx, ctx)}
  `) as UnitRow[];

  return rows[0] ? toView(rows[0]) : null;
}

export type UnitWriteOutcome =
  | { outcome: "ok"; unit: UnitView }
  | { outcome: "not_found" }
  | { outcome: "stale" }
  | { outcome: "duplicate_code" }
  | { outcome: "duplicate_office" }
  | { outcome: "office_not_found" }
  | { outcome: "parent_not_allowed"; allowedParents: readonly string[] }
  | { outcome: "hierarchy_cycle" }
  | { outcome: "immutable"; fields: ("officeId" | "unitKind" | "orgLevel")[] }
  | { outcome: "scope_denied" };

type OfficeRow = { id: string; parent_office_id: string | null };
type ParentUnitRow = { unit_kind: string };

/** The parent office of `officeId` and the kind of the unit registered on it, or `null` for each. */
async function parentUnitKind(
  tx: Bun.SQL,
  tenantId: string,
  officeId: string
): Promise<{
  found: boolean;
  parentOfficeId: string | null;
  kind: string | null;
}> {
  const offices = (await tx`
    SELECT o.id, o.parent_office_id
    FROM awcms_offices o
    WHERE o.tenant_id = ${tenantId} AND o.id = ${officeId}::uuid
      AND o.deleted_at IS NULL
  `) as OfficeRow[];
  const office = offices[0];

  if (!office) {
    return { found: false, parentOfficeId: null, kind: null };
  }

  if (!office.parent_office_id) {
    return { found: true, parentOfficeId: null, kind: null };
  }

  const parents = (await tx`
    SELECT u.unit_kind
    FROM awcms_ssk_units u
    WHERE u.tenant_id = ${tenantId} AND u.office_id = ${office.parent_office_id}::uuid
  `) as ParentUnitRow[];

  return {
    found: true,
    parentOfficeId: office.parent_office_id,
    kind: parents[0]?.unit_kind ?? null
  };
}

export async function createUnit(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  input: UnitWriteInput
): Promise<UnitWriteOutcome> {
  const parent = await parentUnitKind(tx, ctx.tenantId, input.officeId);

  if (!parent.found) {
    return { outcome: "office_not_found" };
  }

  // The write scope first (the policy of `sql/9005` is the second copy): a new unit
  // goes under an office whose unit is in the actor's `ssk.units.manage` reach; a top
  // unit, which has no parent office, needs the all-units scope. An office with no
  // parent only ever takes a top unit, so a wrong kind there is a hierarchy error and
  // reveals nothing about any unit.
  const check = checkParentKind(input.unitKind, parent.kind);
  const reachableOffices = ctx.settings.scopeUnitOffices
    .split(",")
    .filter((id) => id.length > 0);
  const inScope = parent.parentOfficeId
    ? ctx.settings.scopeAll || reachableOffices.includes(parent.parentOfficeId)
    : ctx.settings.scopeAll;

  if (!inScope && (parent.parentOfficeId || check.ok)) {
    return { outcome: "scope_denied" };
  }

  if (!check.ok) {
    return {
      outcome: "parent_not_allowed",
      allowedParents: check.allowedParents
    };
  }

  let id: string | null = null;

  try {
    const rows = (await tx.savepoint(
      (sp) => sp`
      INSERT INTO awcms_ssk_units (
        tenant_id, office_id, institution_office_id, unit_kind, org_level,
        letter_code, letterhead_address, letterhead_contact, status, created_by
      )
      VALUES (
        ${ctx.tenantId}, ${input.officeId}::uuid, ${input.officeId}::uuid,
        ${input.unitKind}, ${check.orgLevel}, ${input.letterCode},
        ${input.letterheadAddress ?? null}, ${input.letterheadContact ?? null},
        ${input.status ?? "active"}, ${ctx.actorId}::uuid
      )
      RETURNING id
    `
    )) as { id: string }[];

    id = rows[0]?.id ?? null;
  } catch (error) {
    // tx-swallow-ok: the failed INSERT ran in a savepoint; a recognised refusal becomes the contract's answer.
    const failure = classifyMasterDataError(error);

    if (!failure) {
      throw error;
    }

    return failureToOutcome(failure);
  }

  if (!id) {
    return { outcome: "scope_denied" };
  }

  const unit = await readUnit(tx, ctx.tenantId, id);

  return unit ? { outcome: "ok", unit } : { outcome: "scope_denied" };
}

function failureToOutcome(
  failure: NonNullable<ReturnType<typeof classifyMasterDataError>>
): UnitWriteOutcome {
  switch (failure.kind) {
    case "DUPLICATE_CODE":
      return { outcome: "duplicate_code" };
    case "DUPLICATE_OFFICE":
      return { outcome: "duplicate_office" };
    case "PARENT_NOT_ALLOWED":
      return {
        outcome: "parent_not_allowed",
        allowedParents: failure.allowedParents
      };
    case "HIERARCHY_CYCLE":
      return { outcome: "hierarchy_cycle" };
    default:
      return { outcome: "scope_denied" };
  }
}

/** A unit by id with no scope filter: for the row a write just made. */
async function readUnit(
  tx: Bun.SQL,
  tenantId: string,
  unitId: string
): Promise<UnitView | null> {
  const rows = (await tx`
    SELECT ${unitColumns(tx)}
    FROM ${unitFrom(tx)}
    WHERE u.tenant_id = ${tenantId} AND u.id = ${unitId}::uuid
  `) as UnitRow[];

  return rows[0] ? toView(rows[0]) : null;
}

type StoredUnit = {
  id: string;
  office_id: string;
  unit_kind: string;
  org_level: string;
  row_version: number;
};

/**
 * `sskUnitUpdate`. The office, kind and level are the identity of a unit (ALG-007
 * step 3): the body must repeat them unchanged, and a different value is refused as
 * `immutable`. `rowVersion` is the optimistic lock. A letterhead field that is not
 * sent keeps its value; one sent as `null` or empty clears it.
 */
export async function updateUnit(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  unitId: string,
  input: UnitWriteInput
): Promise<UnitWriteOutcome> {
  // The scope of `ssk.units.manage` decides whether the unit is visible at all.
  const visible = await getUnitInScope(tx, ctx, unitId);

  if (!visible) {
    return { outcome: "not_found" };
  }

  const stored = (
    (await tx`
      SELECT u.id, u.office_id, u.unit_kind, u.org_level, u.row_version
      FROM awcms_ssk_units u
      WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${unitId}::uuid
      FOR UPDATE
    `) as StoredUnit[]
  )[0];

  if (!stored) {
    return { outcome: "not_found" };
  }

  const changed: ("officeId" | "unitKind" | "orgLevel")[] = [];

  if (stored.office_id !== input.officeId) changed.push("officeId");
  if (stored.unit_kind !== input.unitKind) changed.push("unitKind");
  if (stored.org_level !== input.orgLevel) changed.push("orgLevel");

  if (changed.length > 0) {
    return { outcome: "immutable", fields: changed };
  }

  if (stored.row_version !== input.rowVersion) {
    return { outcome: "stale" };
  }

  try {
    const rows = (await tx.savepoint(
      (sp) => sp`
      UPDATE awcms_ssk_units
      SET letter_code = ${input.letterCode},
          letterhead_address = CASE WHEN ${input.letterheadAddress !== undefined}::boolean
                                    THEN ${input.letterheadAddress ?? null}::text
                                    ELSE letterhead_address END,
          letterhead_contact = CASE WHEN ${input.letterheadContact !== undefined}::boolean
                                    THEN ${input.letterheadContact ?? null}::text
                                    ELSE letterhead_contact END,
          status = ${input.status ?? visible.status},
          row_version = row_version + 1
      WHERE tenant_id = ${ctx.tenantId} AND id = ${unitId}::uuid
        AND row_version = ${stored.row_version}
      RETURNING id
    `
    )) as { id: string }[];

    if (rows.length === 0) {
      return { outcome: "stale" };
    }
  } catch (error) {
    // tx-swallow-ok: the failed UPDATE ran in a savepoint; a recognised refusal becomes the contract's answer.
    const failure = classifyMasterDataError(error);

    if (!failure) {
      throw error;
    }

    return failureToOutcome(failure);
  }

  const unit = await readUnit(tx, ctx.tenantId, unitId);

  return unit ? { outcome: "ok", unit } : { outcome: "not_found" };
}
