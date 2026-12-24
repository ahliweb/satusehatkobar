/**
 * Opens the SSK actor context inside a tenant transaction (docs/ssk/
 * access-control.md section 1, layer 2 and layer 4; `sql/9002` for the policies
 * that read it).
 *
 * Call it once per request, after the platform guard has allowed the permission
 * and before any SSK table is read. It
 *
 *   1. reads the user's SSK product roles (tenant role codes `ssk_<role id>`),
 *   2. reads where the user works today (employment -> term -> office -> SSK unit,
 *      `employment-today.ts`), the organization tree and which of its units the user
 *      heads today,
 *   3. resolves the scope the permission reaches for those roles (`scope.ts`),
 *   4. writes the result as transaction-local settings (`set_config(..., true)`),
 *      and
 *   5. runs the probe read that finds the duty orders the user executes or holds
 *      a step of, and writes those ids too.
 *
 * Nothing is left behind when the transaction ends, and a connection that never
 * called this function carries no actor, so every policy answers with zero rows.
 *
 * It also turns just-in-time compilation off for the transaction. The policies of the
 * SSK tables read other SSK tables, each with a policy of its own, and all of it counts
 * in the estimated cost of a statement. Above a limit PostgreSQL compiles the statement
 * before it runs, which took seconds for reads that then ran in milliseconds
 * (issue #307). It comes first, because the probe read was the slowest of them.
 */
import { activeRoleGrants } from "../../identity-access/application/grant-source";
import {
  SSK_COST_ACCESS_PERMISSIONS,
  SSK_DOCUMENT_ACCESS_PERMISSIONS,
  type SskRoleId
} from "../domain/ssk-permissions";
import {
  resolveVisibility,
  scopesForPermission,
  sskRolesFromRoleCodes,
  type SskUnitNode,
  type SskVisibility
} from "../domain/scope";
import {
  EMPLOYED_TODAY,
  NEWER_EMPLOYMENT_FIRST,
  TERM_TODAY
} from "./employment-today";

/** The most probe ids one request carries. More is cut off, which hides rows rather than showing extra ones. */
export const MAX_PROBE_IDS = 20000;

export type SskActorContext = {
  tenantId: string;
  actorId: string;
  permissionKey: string;
  visibility: SskVisibility;
  /** What every scope of the actor is resolved from; `reachOf` reads it. */
  standing: {
    roles: readonly SskRoleId[];
    actorUnitId: string | null;
    units: readonly SskUnitNode[];
  };
  /** Duty orders the actor executes ("milik") or holds a step of ("langkah"). */
  probeDutyOrderIds: readonly string[];
  /** The values written to the settings; the list query repeats the same predicate with them. */
  settings: {
    scopeAll: boolean;
    scopeUnits: string;
    /** The offices of the units in scope: a new unit is written under one of them. */
    scopeUnitOffices: string;
    scopeOwn: boolean;
    scopeDutyOrders: string;
  };
};

type RoleRow = { role_code: string };
type UnitRow = {
  id: string;
  office_id: string;
  parent_office_id: string | null;
  institution_office_id: string;
  headed: boolean;
};

async function setSetting(
  tx: Bun.SQL,
  name: string,
  value: string
): Promise<void> {
  // Third argument true: local to this transaction.
  await tx`SELECT set_config(${name}, ${value}, true)`;
}

/** Clears the whole context. A handler that needs a clean slate calls it; the end of the transaction does it anyway. */
export async function clearSskActorContext(tx: Bun.SQL): Promise<void> {
  for (const name of [
    "ssk.actor_id",
    "ssk.scope_all",
    "ssk.scope_units",
    "ssk.scope_unit_offices",
    "ssk.scope_own",
    "ssk.scope_duty_orders",
    "ssk.probe",
    "ssk.agenda_probe",
    "ssk.agenda_reason",
    "ssk.conflict_probe",
    "ssk.cost_access",
    "ssk.document_access"
  ]) {
    await setSetting(tx, name, "");
  }
}

/**
 * Does the scope of the present request hold a unit of the dinas? What every institution
 * shares (the list of budget codes, the regional logo) is written from there only, and
 * the policies of the database use this same expression. No role holds such a permission
 * for every unit, so `ssk.scope_all` opens nothing here.
 */
export async function scopeHoldsDinas(tx: Bun.SQL): Promise<boolean> {
  const [row] = (await tx`
    SELECT 'dinas' = ANY (awcms_ssk_scope_org_levels()) AS holds
  `) as { holds: boolean }[];

  return row!.holds;
}

/**
 * How far another permission of the same actor reaches, for a request that has to know it
 * and keeps its own: an official reads more agendas than they may confirm. It is resolved
 * from what the context already read, so the settings that the policies judge this request
 * by stay as they are. The reach says where, not whether the session may use the permission
 * now; that is the guard's to decide.
 */
export function reachOf(
  ctx: SskActorContext,
  permissionKey: string
): SskVisibility {
  const { roles, actorUnitId, units } = ctx.standing;

  return resolveVisibility({
    scopes: scopesForPermission(permissionKey, roles),
    actorUnitId,
    units
  });
}

export async function enterSskActorContext(
  tx: Bun.SQL,
  input: { tenantId: string; tenantUserId: string; permissionKey: string }
): Promise<SskActorContext> {
  const { tenantId, tenantUserId, permissionKey } = input;

  await setSetting(tx, "jit", "off");

  // The actor first: the unit and organisation reads below are behind policies
  // that require one. An id that is not a uuid never reaches this point.
  await clearSskActorContext(tx);
  await setSetting(tx, "ssk.actor_id", tenantUserId);

  const roleRows = (await tx`
    SELECT DISTINCT r.role_code
    FROM (${activeRoleGrants(tx, tenantId)}) g
    JOIN awcms_roles r ON r.id = g.role_id AND r.tenant_id = ${tenantId}
    WHERE g.tenant_user_id = ${tenantUserId} AND r.deleted_at IS NULL
  `) as RoleRow[];
  const roles = sskRolesFromRoleCodes(roleRows.map((row) => row.role_code));
  const scopes = scopesForPermission(permissionKey, roles);

  // The head of an institution is its final approver, the head of any other unit the
  // superior in charge of it. An acting head counts like a definitive one, for as long
  // as the term runs.
  const unitRows = (await tx`
    SELECT u.id, u.office_id, o.parent_office_id, u.institution_office_id,
      EXISTS (
        SELECT 1 FROM awcms_ssk_office_holders h
        WHERE h.tenant_id = u.tenant_id AND h.unit_id = u.id
          AND h.tenant_user_id = ${tenantUserId}
          AND (
            h.role_key = 'unit_head'
            OR (
              h.role_key = 'final_approver'
              AND u.office_id = u.institution_office_id
            )
          )
          AND h.revoked_at IS NULL
          AND h.effective_from <= now()
          AND (h.effective_to IS NULL OR h.effective_to > now())
      ) AS headed
    FROM awcms_ssk_units u
    JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
    WHERE u.tenant_id = ${tenantId}
  `) as UnitRow[];
  const units: SskUnitNode[] = unitRows.map((row) => ({
    id: row.id,
    officeId: row.office_id,
    parentOfficeId: row.parent_office_id,
    institutionOfficeId: row.institution_office_id,
    headed: row.headed
  }));

  // The actor's unit: the office of the term that covers today. Someone who starts in a
  // new employment before the former one has ended works in the newer one; when its office
  // is no SSK unit, in the former one until it ends.
  const actorUnitRows = (await tx`
    SELECT u.id
    FROM awcms_hr_employments e
    JOIN awcms_hr_employment_terms t
      ON t.tenant_id = e.tenant_id AND t.employment_id = e.id
     AND ${tx.unsafe(TERM_TODAY)}
    JOIN awcms_ssk_units u
      ON u.tenant_id = t.tenant_id AND u.office_id = t.office_id
    WHERE e.tenant_id = ${tenantId} AND e.tenant_user_id = ${tenantUserId}
      AND ${tx.unsafe(EMPLOYED_TODAY)}
    ORDER BY ${tx.unsafe(NEWER_EMPLOYMENT_FIRST)}
    LIMIT 1
  `) as { id: string }[];
  const actorUnitId = actorUnitRows[0]?.id ?? null;

  const visibility = resolveVisibility({ scopes, actorUnitId, units });
  const scopeUnits = visibility.unitIds.join(",");
  const inScope = new Set(visibility.unitIds);
  const scopeUnitOffices = units
    .filter((unit) => inScope.has(unit.id))
    .map((unit) => unit.officeId)
    .join(",");

  // The probe read: which duty orders do I execute, or hold a step of? It runs
  // BEFORE the scope settings are written, so the only rows the policies open
  // during it are the probe branches (the actor's own member rows and steps), not
  // every row of the actor's units. Only the scopes that allow it probe at all.
  // The flag is turned off again before anything else runs.
  const probeIds = new Set<string>();

  if (visibility.own || visibility.step) {
    await setSetting(tx, "ssk.probe", "on");

    try {
      // Each probe query repeats the policy's probe branch as an explicit
      // predicate: the API must not depend on row level security to narrow the
      // result to the actor's own rows (the policy is the second copy).
      if (visibility.own) {
        const rows = (await tx`
          SELECT DISTINCT m.duty_order_id AS id
          FROM awcms_ssk_duty_order_members m
          JOIN awcms_hr_employments e
            ON e.tenant_id = m.tenant_id AND e.id = m.employment_id
          WHERE m.tenant_id = ${tenantId}
            AND e.tenant_user_id = ${tenantUserId}
          LIMIT ${MAX_PROBE_IDS}
        `) as { id: string }[];

        for (const row of rows) {
          probeIds.add(row.id);
        }
      }

      if (visibility.step) {
        const rows = (await tx`
          SELECT DISTINCT s.duty_order_id AS id
          FROM awcms_ssk_approval_steps s
          WHERE s.tenant_id = ${tenantId}
            AND (
              (
                s.state IN ('open', 'approved', 'returned', 'rejected', 'closed')
                AND EXISTS (
                  SELECT 1 FROM awcms_ssk_office_holders h
                  WHERE h.tenant_id = s.tenant_id
                    AND h.unit_id = s.unit_id
                    AND h.role_key = s.role_key
                    AND h.tenant_user_id = ${tenantUserId}
                    AND h.revoked_at IS NULL
                    AND h.effective_from <= now()
                    AND (h.effective_to IS NULL OR h.effective_to > now())
                )
              )
              OR EXISTS (
                SELECT 1 FROM awcms_ssk_approval_decisions dd
                WHERE dd.tenant_id = s.tenant_id
                  AND dd.step_id = s.id
                  AND dd.decided_by = ${tenantUserId}
              )
            )
          LIMIT ${MAX_PROBE_IDS}
        `) as { id: string }[];

        for (const row of rows) {
          probeIds.add(row.id);
        }
      }
    } finally {
      await setSetting(tx, "ssk.probe", "");
    }
  }

  const scopeDutyOrders = [...probeIds].slice(0, MAX_PROBE_IDS).join(",");

  await setSetting(tx, "ssk.scope_all", visibility.all ? "on" : "");
  await setSetting(tx, "ssk.scope_units", scopeUnits);
  await setSetting(tx, "ssk.scope_unit_offices", scopeUnitOffices);
  await setSetting(tx, "ssk.scope_own", visibility.own ? "on" : "");
  await setSetting(tx, "ssk.scope_duty_orders", scopeDutyOrders);

  // The cost lines open only to a request made with a cost permission, and only when
  // that permission reaches something at all (REQ-034: the letter office reads an
  // order and never its amounts).
  const reachesSomething =
    visibility.all ||
    visibility.unitIds.length > 0 ||
    visibility.own ||
    visibility.step;

  await setSetting(
    tx,
    "ssk.cost_access",
    reachesSomething && SSK_COST_ACCESS_PERMISSIONS.includes(permissionKey)
      ? "on"
      : ""
  );

  // The full employee numbers of the rounds open only to a request made with the
  // permission of the print form (REQ-035).
  await setSetting(
    tx,
    "ssk.document_access",
    reachesSomething && SSK_DOCUMENT_ACCESS_PERMISSIONS.includes(permissionKey)
      ? "on"
      : ""
  );

  return {
    tenantId,
    actorId: tenantUserId,
    permissionKey,
    visibility,
    standing: { roles, actorUnitId, units },
    probeDutyOrderIds: [...probeIds],
    settings: {
      scopeAll: visibility.all,
      scopeUnits,
      scopeUnitOffices,
      scopeOwn: visibility.own,
      scopeDutyOrders
    }
  };
}
