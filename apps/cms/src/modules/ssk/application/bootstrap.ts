/**
 * The bootstrap of a tenant's first SSK units and first institution administrator
 * (issue S1/26; `docs/ssk/runbook-operasi.md`).
 *
 * Why it exists: no role holds the `semua` scope of `ssk.units.manage`, so the API can
 * never create the first dinas, UPTD or puskesmas. An operator runs this once per
 * tenant, with the OWNER connection of the deployment (the `migrate` service), from a
 * plan file that is never committed.
 *
 * Properties, each held by `tests/integration/ssk-bootstrap.integration.test.ts`:
 *   - Idempotent. A second run with the same plan changes nothing and says "unchanged".
 *   - All or nothing. Everything runs in one transaction; any conflict (a code taken by
 *     another unit, an office under another parent, a unit of another kind) refuses the
 *     whole plan and writes nothing. Nothing existing is ever overwritten.
 *   - Dry run by default. A dry run executes the same statements and rolls them back, so
 *     what it reports is what an apply would do.
 *   - Fails closed on the wrong connection: it refuses to run as the application or
 *     worker role, whose row level security would make the result partial.
 *   - Audited. An apply writes `ssk.bootstrap.applied` in the same transaction as the
 *     writes; a refused apply writes `ssk.bootstrap.refused`. Rows carry counts and codes
 *     only (REQ-036): never an office name, a letter code or a user id.
 *   - Writes through the owners. Offices, the role, its permissions and the role grant are
 *     written by `tenant_admin` and `identity_access` (their own writers, which add their
 *     own audit rows and grant events, with the recorded user as the actor); this file
 *     writes only `awcms_ssk_units`. A direct write would break the one-owner rule of
 *     `modules:table-writes:check` and skip those audit rows.
 *   - The first administrator only receives the role `ssk_admin_lembaga` and the
 *     permissions the spec grants it. The user, and the employment that places the user
 *     in a unit, are made by the platform and HR screens; a missing employment is
 *     reported as a warning, never created here (it would mean writing a person).
 */
import { randomUUID } from "node:crypto";

import { withTenantOrThrow } from "../../../lib/database/tenant-context";
import {
  grantRolePolicy,
  subjectHoldsRole
} from "../../identity-access/application/access-policy-writer";
import {
  createRole,
  grantPermissionToRole,
  listRolePermissionsForRoles
} from "../../identity-access/application/role-admin";
import { createOffice } from "../../tenant-admin/application/office-directory";
import {
  INSTITUTION_ADMIN_ROLE_CODE,
  INSTITUTION_ADMIN_ROLE_NAME,
  institutionAdminPermissionKeys,
  officeTypeFor,
  type BootstrapPlan
} from "../domain/bootstrap-plan";
import { checkParentKind } from "../domain/unit-hierarchy";
import { EMPLOYED_TODAY, TERM_TODAY } from "./employment-today";
import { recordBootstrapAudit } from "./ssk-audit-log";

export type BootstrapUnitAction =
  | "create"
  | "attach"
  | "unchanged"
  | "conflict"
  /** Not evaluated: an earlier conflict, or an unresolved parent, stops the writes. */
  | "skipped";

export type BootstrapConflictCode =
  | "office_parent_mismatch"
  | "unit_differs"
  | "letter_code_taken"
  | "recorded_by_not_found"
  | "admin_user_not_found"
  | "permission_missing"
  /** A live role with the institution administrator code is a system role: it is never granted. */
  | "role_is_system";

export type BootstrapReport = {
  mode: "dry_run" | "apply";
  units: {
    key: string;
    action: BootstrapUnitAction;
    reason?: BootstrapConflictCode;
  }[];
  admin: {
    requested: boolean;
    roleCreated: boolean;
    permissionsGranted: number;
    assigned: boolean;
    /** A warning, not a refusal: the user has no active employment in an SSK unit yet. */
    employedInUnit: boolean | null;
  };
  conflicts: BootstrapConflictCode[];
  counts: {
    created: number;
    attached: number;
    unchanged: number;
    written: number;
  };
};

export class BootstrapError extends Error {
  constructor(
    readonly code:
      "wrong_connection" | "tenant_not_found" | "tenant_not_active",
    message: string
  ) {
    super(message);
    this.name = "BootstrapError";
  }
}

/** Thrown inside the transaction to roll it back; carries the report. */
class RollbackWithReport extends Error {
  constructor(readonly report: BootstrapReport) {
    super("bootstrap rollback");
  }
}

type OfficeRow = { id: string; parent_office_id: string | null };
type UnitRow = { id: string; unit_kind: string; letter_code: string };

async function assertOwnerConnection(sql: Bun.SQL): Promise<void> {
  const rows = (await sql`
    SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user
  `) as { rolsuper: boolean; rolbypassrls: boolean }[];
  const role = rows[0];

  if (!role || !(role.rolsuper || role.rolbypassrls)) {
    throw new BootstrapError(
      "wrong_connection",
      "Run this with the owner connection of the deployment (the migrate service): the application and worker roles cannot write the first units."
    );
  }
}

async function resolveTenant(
  sql: Bun.SQL,
  tenantCode: string
): Promise<string> {
  const rows = (await sql`
    SELECT id, status FROM awcms_tenants WHERE tenant_code = ${tenantCode}
  `) as { id: string; status: string }[];
  const tenant = rows[0];

  if (!tenant) {
    throw new BootstrapError("tenant_not_found", "No tenant has that code.");
  }

  if (tenant.status !== "active") {
    throw new BootstrapError("tenant_not_active", "The tenant is not active.");
  }

  return tenant.id;
}

async function tenantUserExists(
  tx: Bun.SQL,
  tenantId: string,
  tenantUserId: string
): Promise<boolean> {
  const rows = (await tx`
    SELECT 1 FROM awcms_tenant_users
    WHERE tenant_id = ${tenantId} AND id = ${tenantUserId}::uuid AND status = 'active'
  `) as unknown[];

  return rows.length > 0;
}

export async function runBootstrap(
  sql: Bun.SQL,
  plan: BootstrapPlan,
  options: { apply: boolean; correlationId?: string }
): Promise<BootstrapReport> {
  await assertOwnerConnection(sql);

  const tenantId = await resolveTenant(sql, plan.tenantCode);
  const runId = randomUUID();

  try {
    const report = await withTenantOrThrow(
      sql,
      tenantId,
      async (tx) => {
        const built = await buildReport(tx, tenantId, plan, options.apply);

        if (options.apply && built.conflicts.length === 0) {
          await recordBootstrapAudit(
            tx,
            { tenantId, correlationId: options.correlationId },
            {
              action: "bootstrapApplied",
              runId,
              attributes: {
                operationId: "sskBootstrap",
                status: "applied",
                count: built.counts.written
              }
            }
          );

          return built;
        }

        // A dry run and a refused plan both end by rolling everything back.
        throw new RollbackWithReport(built);
      },
      { workClass: "maintenance" }
    );

    return report;
  } catch (error) {
    if (!(error instanceof RollbackWithReport)) {
      throw error;
    }

    const report = error.report;

    if (options.apply && report.conflicts.length > 0) {
      await withTenantOrThrow(
        sql,
        tenantId,
        (tx) =>
          recordBootstrapAudit(
            tx,
            { tenantId, correlationId: options.correlationId },
            {
              action: "bootstrapRefused",
              runId,
              attributes: {
                operationId: "sskBootstrap",
                status: "refused",
                reason: report.conflicts[0]!,
                count: report.conflicts.length
              }
            }
          ),
        { workClass: "maintenance" }
      );
    }

    return report;
  }
}

async function buildReport(
  tx: Bun.TransactionSQL,
  tenantId: string,
  plan: BootstrapPlan,
  apply: boolean
): Promise<BootstrapReport> {
  const report: BootstrapReport = {
    mode: apply ? "apply" : "dry_run",
    units: [],
    admin: {
      requested: plan.institutionAdmin !== null,
      roleCreated: false,
      permissionsGranted: 0,
      assigned: false,
      employedInUnit: null
    },
    conflicts: [],
    counts: { created: 0, attached: 0, unchanged: 0, written: 0 }
  };
  const conflict = (code: BootstrapConflictCode) => {
    if (!report.conflicts.includes(code)) {
      report.conflicts.push(code);
    }
  };

  if (!(await tenantUserExists(tx, tenantId, plan.recordedBy))) {
    conflict("recorded_by_not_found");

    return report;
  }

  const officeByKey = new Map<string, string>();
  const kindByKey = new Map<string, string>();

  for (const unit of plan.units) {
    kindByKey.set(unit.key, unit.kind);

    // A unit whose parent has no office (the parent conflicted or was skipped) cannot be
    // checked against its parent.
    if (unit.parent !== null && !officeByKey.has(unit.parent)) {
      report.units.push({ key: unit.key, action: "skipped" });
      continue;
    }

    const expectedParentOffice =
      unit.parent === null ? null : (officeByKey.get(unit.parent) ?? null);
    const rule = checkParentKind(
      unit.kind,
      unit.parent === null ? null : (kindByKey.get(unit.parent) ?? null)
    );

    if (!rule.ok) {
      // parseBootstrapPlan already refused this; a caller that skipped it still stops here.
      throw new Error("The plan was not checked by parseBootstrapPlan.");
    }

    const offices = (await tx`
      SELECT id, parent_office_id FROM awcms_offices
      WHERE tenant_id = ${tenantId} AND office_code = ${unit.officeCode}
        AND deleted_at IS NULL
    `) as OfficeRow[];
    const office = offices[0] ?? null;

    if (office && office.parent_office_id !== expectedParentOffice) {
      report.units.push({
        key: unit.key,
        action: "conflict",
        reason: "office_parent_mismatch"
      });
      conflict("office_parent_mismatch");
      officeByKey.set(unit.key, office.id);
      continue;
    }

    let officeId = office?.id ?? null;
    let existingUnit: UnitRow | null = null;

    if (officeId) {
      const units = (await tx`
        SELECT id, unit_kind, letter_code FROM awcms_ssk_units
        WHERE tenant_id = ${tenantId} AND office_id = ${officeId}::uuid
      `) as UnitRow[];

      existingUnit = units[0] ?? null;
    }

    if (existingUnit) {
      const same =
        existingUnit.unit_kind === unit.kind &&
        existingUnit.letter_code === unit.letterCode;

      report.units.push(
        same
          ? { key: unit.key, action: "unchanged" }
          : { key: unit.key, action: "conflict", reason: "unit_differs" }
      );

      if (same) {
        report.counts.unchanged += 1;
      } else {
        conflict("unit_differs");
      }

      officeByKey.set(unit.key, officeId!);
      continue;
    }

    const taken = (await tx`
      SELECT 1 FROM awcms_ssk_units
      WHERE tenant_id = ${tenantId} AND letter_code = ${unit.letterCode}
    `) as unknown[];

    if (taken.length > 0) {
      report.units.push({
        key: unit.key,
        action: "conflict",
        reason: "letter_code_taken"
      });
      conflict("letter_code_taken");

      if (officeId) {
        officeByKey.set(unit.key, officeId);
      }

      continue;
    }

    // Once a conflict exists the plan is refused: keep looking for more conflicts, but
    // write nothing more (the whole transaction is rolled back in any case).
    if (report.conflicts.length > 0) {
      report.units.push({ key: unit.key, action: "skipped" });
      continue;
    }

    if (!officeId) {
      // The office belongs to `tenant_admin`: its own writer creates it (and audits it).
      const created = await createOffice(tx, tenantId, plan.recordedBy, {
        officeCode: unit.officeCode,
        officeName: unit.name,
        officeType: officeTypeFor(unit),
        parentOfficeId: expectedParentOffice
      });

      officeId = created.id;
      report.counts.written += 1;
    }

    await tx`
      INSERT INTO awcms_ssk_units (
        tenant_id, office_id, institution_office_id, unit_kind, org_level,
        letter_code, status, created_by
      )
      VALUES (
        ${tenantId}, ${officeId}::uuid, ${officeId}::uuid, ${unit.kind},
        ${rule.orgLevel}, ${unit.letterCode}, 'active', ${plan.recordedBy}::uuid
      )
    `;
    report.counts.written += 1;
    officeByKey.set(unit.key, officeId);

    if (office) {
      report.units.push({ key: unit.key, action: "attach" });
      report.counts.attached += 1;
    } else {
      report.units.push({ key: unit.key, action: "create" });
      report.counts.created += 1;
    }
  }

  if (plan.institutionAdmin && report.conflicts.length === 0) {
    await grantInstitutionAdmin(
      tx,
      tenantId,
      plan.institutionAdmin.tenantUserId,
      plan.recordedBy,
      report,
      conflict
    );
  }

  return report;
}

async function grantInstitutionAdmin(
  tx: Bun.TransactionSQL,
  tenantId: string,
  adminUserId: string,
  recordedBy: string,
  report: BootstrapReport,
  conflict: (code: BootstrapConflictCode) => void
): Promise<void> {
  if (!(await tenantUserExists(tx, tenantId, adminUserId))) {
    conflict("admin_user_not_found");

    return;
  }

  const wanted = institutionAdminPermissionKeys();
  const catalogue = (await tx`
    SELECT id, module_key || '.' || activity_code || '.' || action AS key
    FROM awcms_permissions
    WHERE module_key = 'ssk'
  `) as { id: string; key: string }[];
  const idByKey = new Map(catalogue.map((row) => [row.key, row.id]));

  if (wanted.some((key) => !idByKey.has(key))) {
    conflict("permission_missing");

    return;
  }

  const roles = (await tx`
    SELECT id, is_system FROM awcms_roles
    WHERE tenant_id = ${tenantId} AND role_code = ${INSTITUTION_ADMIN_ROLE_CODE}
      AND deleted_at IS NULL
  `) as { id: string; is_system: boolean }[];

  // Like every writer of a grant (`access-assignment-writers.test.ts`), refuse a system
  // role: the seeded `owner` carries the whole permission catalogue, and a grant of it
  // must never come from here. The role this file creates is never a system role.
  if (roles[0]?.is_system) {
    conflict("role_is_system");

    return;
  }

  let roleId = roles[0]?.id ?? null;

  if (!roleId) {
    // The role belongs to `identity_access`: its own writer creates it (and audits it).
    const created = await createRole(tx, tenantId, recordedBy, {
      roleCode: INSTITUTION_ADMIN_ROLE_CODE,
      roleName: INSTITUTION_ADMIN_ROLE_NAME
    });

    roleId = created.id;
    report.admin.roleCreated = true;
    report.counts.written += 1;
  }

  const heldByRole = await listRolePermissionsForRoles(tx, tenantId, [roleId]);
  const heldIds = new Set((heldByRole.get(roleId) ?? []).map((row) => row.id));

  for (const key of wanted) {
    const permissionId = idByKey.get(key)!;

    if (heldIds.has(permissionId)) {
      continue;
    }

    const granted = await grantPermissionToRole(
      tx,
      tenantId,
      recordedBy,
      roleId,
      permissionId
    );

    if (granted.outcome !== "granted") {
      throw new Error(`The permission grant was refused: ${granted.outcome}.`);
    }

    report.admin.permissionsGranted += 1;
    report.counts.written += 1;
  }

  const assigned = await subjectHoldsRole(tx, tenantId, adminUserId, roleId);

  if (!assigned) {
    // The grant belongs to `identity_access`: its own writer records the grant and its event.
    await grantRolePolicy(tx, tenantId, {
      tenantUserId: adminUserId,
      roleId,
      grantedByTenantUserId: recordedBy
    });
    report.admin.assigned = true;
    report.counts.written += 1;
  }

  const employed = (await tx`
    SELECT 1
    FROM awcms_hr_employments e
    JOIN awcms_hr_employment_terms t
      ON t.tenant_id = e.tenant_id AND t.employment_id = e.id
     AND ${tx.unsafe(TERM_TODAY)}
    JOIN awcms_ssk_units u ON u.tenant_id = t.tenant_id AND u.office_id = t.office_id
    WHERE e.tenant_id = ${tenantId} AND e.tenant_user_id = ${adminUserId}::uuid
      AND ${tx.unsafe(EMPLOYED_TODAY)}
    LIMIT 1
  `) as unknown[];

  report.admin.employedInUnit = employed.length > 0;
}
