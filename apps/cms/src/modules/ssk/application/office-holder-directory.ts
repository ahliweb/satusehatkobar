/**
 * The office holder register (REQ-031, ALG-003 step 4, THR-003): who holds an
 * approval office in a unit, in what capacity, under which decree, and for how long.
 *
 * A term is `[effectiveFrom, end)`: `effectiveTo` is EXCLUSIVE, and a revoked term
 * ends at the earlier of `effectiveTo` and `revokedAt`. Two definitive terms of one
 * office in one unit never overlap; the exclusion constraint of `sql/9004` enforces
 * it and the API reports the refusal as `HOLDER_OVERLAP`.
 */
import {
  encodeKeysetCursor,
  keysetCursorCreatedAtSql,
  type KeysetCursor
} from "../../_shared/keyset-pagination";
import type { OfficeHolderWriteInput } from "../domain/master-data-validation";
import { roleLabel } from "../domain/ssk-labels";
import { classifyMasterDataError, likePattern } from "./master-data-support";
import type { SskActorContext } from "./ssk-actor-context";

export type OfficeHolderView = {
  id: string;
  unitId: string;
  unitName: string;
  roleKey: string;
  roleLabel: string;
  tenantUserId: string;
  holderName: string;
  capacity: string;
  decreeRef: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
};

type HolderRow = {
  id: string;
  unit_id: string;
  unit_name: string;
  role_key: string;
  tenant_user_id: string;
  holder_name: string | null;
  capacity: string;
  decree_ref: string;
  effective_from: unknown;
  effective_to: unknown;
  revoked_at: unknown;
  revoke_reason: string | null;
  created_at_cursor?: string;
};

function iso(value: unknown): string | null {
  if (value instanceof Date) {
    return value.toISOString();
  }

  return typeof value === "string" ? new Date(value).toISOString() : null;
}

function toView(row: HolderRow): OfficeHolderView {
  return {
    id: row.id,
    unitId: row.unit_id,
    unitName: row.unit_name,
    roleKey: row.role_key,
    roleLabel: roleLabel(row.role_key),
    tenantUserId: row.tenant_user_id,
    holderName: row.holder_name ?? "",
    capacity: row.capacity,
    decreeRef: row.decree_ref,
    effectiveFrom: iso(row.effective_from) ?? "",
    effectiveTo: iso(row.effective_to),
    revokedAt: iso(row.revoked_at),
    revokeReason: row.revoke_reason
  };
}

/** The name comes from the person's profile, joined at read time and never copied into the register. */
function holderFrom(tx: Bun.SQL) {
  return tx`
    awcms_ssk_office_holders h
    JOIN awcms_ssk_units u ON u.tenant_id = h.tenant_id AND u.id = h.unit_id
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    LEFT JOIN awcms_tenant_users tu
      ON tu.tenant_id = h.tenant_id AND tu.id = h.tenant_user_id
    LEFT JOIN awcms_identities i
      ON i.tenant_id = tu.tenant_id AND i.id = tu.identity_id
    LEFT JOIN awcms_profiles p
      ON p.tenant_id = i.tenant_id AND p.id = i.profile_id
  `;
}

function holderColumns(tx: Bun.SQL) {
  return tx`
    h.id, h.unit_id, o.office_name AS unit_name, h.role_key, h.tenant_user_id,
    p.display_name AS holder_name, h.capacity, h.decree_ref, h.effective_from,
    h.effective_to, h.revoked_at, h.revoke_reason
  `;
}

/** The API's copy of the read scope (alias `h`). */
function holderScopePredicate(tx: Bun.SQL, ctx: SskActorContext) {
  const s = ctx.settings;

  return tx`(
    ${s.scopeAll}::boolean
    OR h.unit_id IN (
      SELECT unnest(string_to_array(nullif(${s.scopeUnits}::text, ''), ',')::uuid[])
    )
  )`;
}

export type OfficeHolderFilters = {
  search: string | null;
  limit: number;
  unitId: string | null;
  /** A calendar date (`YYYY-MM-DD`) in the tenant's time zone. */
  activeOn: string | null;
};

export async function listOfficeHolders(
  tx: Bun.SQL,
  ctx: SskActorContext,
  filters: OfficeHolderFilters,
  cursor: KeysetCursor | null
): Promise<{ items: OfficeHolderView[]; nextCursor: string | null }> {
  const searchLike = filters.search ? likePattern(filters.search) : null;
  const cursorCreatedAt = cursor ? cursor.createdAt : null;
  const cursorId = cursor ? cursor.id : null;

  // The calendar day in the tenant's own time zone: [00:00 of the day, 00:00 of the next).
  const rows = (await tx`
    WITH tz AS (
      SELECT coalesce(
        (SELECT s.timezone FROM awcms_tenant_settings s
          WHERE s.tenant_id = ${ctx.tenantId}),
        'Asia/Jakarta'
      ) AS name
    )
    SELECT ${holderColumns(tx)},
           ${tx.unsafe(keysetCursorCreatedAtSql("h"))} AS created_at_cursor
    FROM ${holderFrom(tx)}, tz
    WHERE h.tenant_id = ${ctx.tenantId}
      AND ${holderScopePredicate(tx, ctx)}
      AND (${filters.unitId}::uuid IS NULL OR h.unit_id = ${filters.unitId}::uuid)
      AND (${filters.activeOn}::date IS NULL
           OR tstzrange(
                h.effective_from,
                greatest(h.effective_from,
                  coalesce(least(h.effective_to, h.revoked_at), 'infinity'::timestamptz)),
                '[)')
              && tstzrange(
                (${filters.activeOn}::date)::timestamp AT TIME ZONE tz.name,
                ((${filters.activeOn}::date) + 1)::timestamp AT TIME ZONE tz.name,
                '[)'))
      AND (${searchLike}::text IS NULL
           OR p.display_name ILIKE ${searchLike}::text ESCAPE '\\'
           OR o.office_name ILIKE ${searchLike}::text ESCAPE '\\'
           OR h.decree_ref ILIKE ${searchLike}::text ESCAPE '\\')
      AND (${cursorCreatedAt}::timestamptz IS NULL
           OR (h.created_at, h.id) < (${cursorCreatedAt}::timestamptz, ${cursorId}::uuid))
    ORDER BY h.created_at DESC, h.id DESC
    LIMIT ${filters.limit + 1}
  `) as HolderRow[];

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

/** One term with no scope filter: for the row a write just made or an id the caller already proved. */
export async function readOfficeHolder(
  tx: Bun.SQL,
  tenantId: string,
  officeHolderId: string
): Promise<OfficeHolderView | null> {
  const rows = (await tx`
    SELECT ${holderColumns(tx)}
    FROM ${holderFrom(tx)}
    WHERE h.tenant_id = ${tenantId} AND h.id = ${officeHolderId}::uuid
  `) as HolderRow[];

  return rows[0] ? toView(rows[0]) : null;
}

export type AssignOutcome =
  | { outcome: "ok"; holder: OfficeHolderView }
  | { outcome: "unit_not_found" }
  | { outcome: "unit_inactive" }
  | { outcome: "user_not_found" }
  | { outcome: "overlap" }
  | { outcome: "scope_denied" };

type UnitProbe = { id: string; status: string };

export async function assignOfficeHolder(
  tx: Bun.TransactionSQL,
  ctx: SskActorContext,
  input: OfficeHolderWriteInput
): Promise<AssignOutcome> {
  // Any acting user can read a unit (its name is on duty orders); whether this
  // actor may WRITE under it is the scope of the assign permission.
  const unit = (
    (await tx`
      SELECT u.id, u.status
      FROM awcms_ssk_units u
      WHERE u.tenant_id = ${ctx.tenantId} AND u.id = ${input.unitId}::uuid
    `) as UnitProbe[]
  )[0];

  if (!unit) {
    return { outcome: "unit_not_found" };
  }

  const inScope =
    ctx.settings.scopeAll || ctx.visibility.unitIds.includes(input.unitId);

  if (!inScope) {
    return { outcome: "scope_denied" };
  }

  if (unit.status !== "active") {
    return { outcome: "unit_inactive" };
  }

  const holder = (await tx`
    SELECT tu.id
    FROM awcms_tenant_users tu
    WHERE tu.tenant_id = ${ctx.tenantId} AND tu.id = ${input.tenantUserId}::uuid
      AND tu.status = 'active'
  `) as { id: string }[];

  if (holder.length === 0) {
    return { outcome: "user_not_found" };
  }

  let id: string | null = null;

  try {
    const rows = (await tx.savepoint(
      (sp) => sp`
      INSERT INTO awcms_ssk_office_holders (
        tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
        effective_from, effective_to, created_by
      )
      VALUES (
        ${ctx.tenantId}, ${input.unitId}::uuid, ${input.roleKey},
        ${input.tenantUserId}::uuid, ${input.capacity}, ${input.decreeRef},
        ${input.effectiveFrom.toISOString()}::timestamptz,
        ${input.effectiveTo ? input.effectiveTo.toISOString() : null}::timestamptz,
        ${ctx.actorId}::uuid
      )
      RETURNING id
    `
    )) as { id: string }[];

    id = rows[0]?.id ?? null;
  } catch (error) {
    // tx-swallow-ok: the failed INSERT ran in a savepoint; a recognised refusal becomes the contract's answer.
    const failure = classifyMasterDataError(error);

    if (failure?.kind === "HOLDER_OVERLAP") {
      return { outcome: "overlap" };
    }

    if (failure?.kind === "UNIT_INACTIVE") {
      return { outcome: "unit_inactive" };
    }

    if (failure?.kind === "SCOPE_DENIED") {
      return { outcome: "scope_denied" };
    }

    throw error;
  }

  const view = id ? await readOfficeHolder(tx, ctx.tenantId, id) : null;

  return view ? { outcome: "ok", holder: view } : { outcome: "scope_denied" };
}

export type RevokeOutcome =
  | { outcome: "ok"; holder: OfficeHolderView }
  | { outcome: "not_found" }
  | { outcome: "already_ended" };

type TermRow = {
  id: string;
  unit_id: string;
  ended: boolean;
};

/**
 * Ends a term early. A term outside the actor's scope answers like one that does
 * not exist. A term that already ended (revoked, or past its `effectiveTo`) is a
 * state conflict; one that has not started yet may be revoked.
 */
export async function revokeOfficeHolder(
  tx: Bun.SQL,
  ctx: SskActorContext,
  officeHolderId: string,
  reason: string
): Promise<RevokeOutcome> {
  const term = (
    (await tx`
      SELECT h.id, h.unit_id,
             (h.revoked_at IS NOT NULL
              OR (h.effective_to IS NOT NULL AND h.effective_to <= now())) AS ended
      FROM awcms_ssk_office_holders h
      WHERE h.tenant_id = ${ctx.tenantId} AND h.id = ${officeHolderId}::uuid
      FOR UPDATE
    `) as TermRow[]
  )[0];

  if (
    !term ||
    !(ctx.settings.scopeAll || ctx.visibility.unitIds.includes(term.unit_id))
  ) {
    return { outcome: "not_found" };
  }

  if (term.ended) {
    return { outcome: "already_ended" };
  }

  const updated = (await tx`
    UPDATE awcms_ssk_office_holders
    SET revoked_at = now(), revoke_reason = ${reason}
    WHERE tenant_id = ${ctx.tenantId} AND id = ${officeHolderId}::uuid
      AND revoked_at IS NULL
    RETURNING id
  `) as { id: string }[];

  if (updated.length === 0) {
    return { outcome: "already_ended" };
  }

  const view = await readOfficeHolder(tx, ctx.tenantId, officeHolderId);

  return view ? { outcome: "ok", holder: view } : { outcome: "not_found" };
}
