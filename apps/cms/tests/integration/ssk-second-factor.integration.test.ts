/**
 * The second factor of an official and of an institution administrator (OD-11,
 * REQ-077), driven through the REAL route handlers against a real PostgreSQL.
 * WORLD-2 of the harness.
 *
 * A permission that only `pejabat` or `admin_lembaga` hold carries
 * `requiresMfaEnrolment` in the module descriptor, so the platform chokepoint
 * refuses it for an account without an enrolled factor. This file proves that the
 * refusal reaches the SSK routes, that it goes away with the factor, and that the
 * roles OD-11 does not cover are never asked.
 *
 *   TST-077-1  an official without a factor is refused on the approval queue and
 *              on a decision, with `MFA_ENROLMENT_REQUIRED`; the refusal is in the
 *              decision log; what the account may read stays readable.
 *   TST-077-2  an institution administrator with a factor registers a unit; the
 *              same request without the factor is refused.
 *   TST-077-3  an operator and an employee without a factor use their own
 *              permissions and are not asked for one.
 *
 * What is NOT proven here: the factor itself (enrolment, codes, reset) is the
 * platform's and has its own suites, and step-up is a different rule
 * (`ssk-master-data-api.integration.test.ts`, THR-003).
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes, randomUUID } from "node:crypto";

import {
  createCookieJar,
  ensureHandlerDatabaseReady,
  getHandlerAdminSql,
  getHandlerDatabaseClient,
  integrationEnabled,
  invoke,
  resetHandlerDatabase,
  teardownHandlerDatabase
} from "./harness";
import {
  disableSecondFactor,
  enrolSecondFactor
} from "../support/ssk-second-factor";
import { hashSessionToken } from "../../src/lib/auth/session-token";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import { MFA_ENROLMENT_REQUIRED_POLICY } from "../../src/modules/identity-access/domain/mfa-enrolment-refusal";
import { lacksRequiredSecondFactor } from "../../src/modules/ssk/application/second-factor-status";
import { POST as setupInitialize } from "../../src/pages/api/v1/setup/initialize";
import { GET as listTasks } from "../../src/pages/api/v1/ssk/approval-tasks/index";
import { POST as decideTask } from "../../src/pages/api/v1/ssk/approval-tasks/[taskId]/decisions";
import { POST as issueDocuments } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/documents";
import {
  GET as listUnits,
  POST as createUnit
} from "../../src/pages/api/v1/ssk/units/index";

// Built at runtime: GitGuardian scans every committed literal.
const OWNER_PASSWORD = randomBytes(12).toString("hex") + "-Aa1!";

type Envelope<T = unknown> = {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: Record<string, unknown> };
};

const admin = () => getHandlerAdminSql();
const suite = integrationEnabled ? describe : describe.skip;
let handlerReady = false;
let tenantId = "";
let counter = 0;
let keyCounter = 0;
let savedMfaEnabled: string | undefined;

type Actor = {
  token: string;
  userId: string;
  identityId: string;
  loginIdentifier: string;
  permissions: ReadonlySet<string>;
};

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

const ADMIN_KEYS = ["ssk.units.read", "ssk.units.manage"] as const;
const OFFICIAL_KEYS = [
  "ssk.duty_decisions.approve",
  "ssk.duty_orders.read",
  "ssk.units.read"
] as const;
const OPERATOR_KEYS = [
  "ssk.documents.read",
  "ssk.documents.publish",
  "ssk.documents.update",
  "ssk.units.read"
] as const;
const EMPLOYEE_KEYS = ["ssk.units.read", "ssk.duty_orders.read"] as const;

/** What the home screen and the unit screen pass to the screen read: the flagged permissions of their own controls. */
const HOME_SCREEN_KEYS = ["ssk.duty_decisions.approve"] as const;
const UNIT_SCREEN_KEYS = [
  "ssk.units.manage",
  "ssk.office_holders.assign",
  "ssk.office_holders.revoke"
] as const;

/** An account with one SSK role, employed at `officeId`, and NO second factor. */
async function seedActor(
  label: string,
  roleCode: string,
  permissionKeys: readonly string[],
  displayName: string,
  officeId: string
): Promise<Actor> {
  counter += 1;
  const tag = `${label}-${counter}`;
  const loginIdentifier = `${tag}@example.test`;
  const sql = admin();
  const profileId = await one(sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${tenantId}, 'person', ${displayName})
    RETURNING id
  `);
  const identityId = await one(sql`
    INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
    VALUES (${tenantId}, ${profileId}, ${loginIdentifier}, 'x')
    RETURNING id
  `);
  const userId = await one(sql`
    INSERT INTO awcms_tenant_users (tenant_id, identity_id)
    VALUES (${tenantId}, ${identityId})
    RETURNING id
  `);
  const token = `ssk-2fa-${tag}-${Math.random().toString(36).slice(2)}`;

  await sql`
    INSERT INTO awcms_sessions (tenant_id, identity_id, token_hash, expires_at)
    VALUES (${tenantId}, ${identityId}, ${hashSessionToken(token)}, now() + interval '8 hours')
  `;

  const existing = (await sql`
    SELECT id FROM awcms_roles WHERE tenant_id = ${tenantId} AND role_code = ${roleCode}
  `) as { id: string }[];
  const roleId =
    existing[0]?.id ??
    (await one(sql`
      INSERT INTO awcms_roles (tenant_id, role_code, role_name)
      VALUES (${tenantId}, ${roleCode}, ${roleCode})
      RETURNING id
    `));

  for (const key of permissionKeys) {
    const [moduleKey, activityCode, action] = key.split(".");
    const permission = await one(sql`
      SELECT id FROM awcms_permissions
      WHERE module_key = ${moduleKey!} AND activity_code = ${activityCode!}
        AND action = ${action!}
    `);

    await sql`
      INSERT INTO awcms_role_permissions (tenant_id, role_id, permission_id)
      VALUES (${tenantId}, ${roleId}, ${permission})
      ON CONFLICT DO NOTHING
    `;
  }

  await withTenantOrThrow(getHandlerDatabaseClient(), tenantId, (tx) =>
    grantRolePolicy(tx, tenantId, {
      tenantUserId: userId,
      roleId,
      grantedByTenantUserId: null,
      reason: "ssk second factor fixture"
    })
  );

  const employment = await one(sql`
    INSERT INTO awcms_hr_employments
      (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
    VALUES (${tenantId}, ${profileId}, ${`9930${String(counter).padStart(4, "0")}`}, '2026-01-01', ${userId})
    RETURNING id
  `);

  await sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from)
    VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01')
  `;

  return {
    token,
    userId,
    identityId,
    loginIdentifier,
    permissions: new Set(permissionKeys)
  };
}

const enrol = (actor: Actor) =>
  enrolSecondFactor(admin(), actor.identityId, actor.loginIdentifier);

async function seedOffice(
  code: string,
  parent: string | null
): Promise<string> {
  return one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${tenantId}, ${code}, ${`Kantor ${code}`}, ${parent})
    RETURNING id
  `);
}

function call<T = unknown>(
  handler: Parameters<typeof invoke>[0],
  method: "GET" | "POST",
  path: string,
  token: string,
  options: { params?: Record<string, string>; body?: unknown } = {}
) {
  const headers: Record<string, string> = {
    "x-awcms-tenant-id": tenantId,
    "content-type": "application/json",
    authorization: `Bearer ${token}`
  };

  if (method !== "GET") {
    keyCounter += 1;
    headers["idempotency-key"] = `2fa-key-${keyCounter}`;
  }

  return invoke<Envelope<T>>(handler, {
    method,
    path,
    headers,
    params: options.params,
    body: options.body,
    locals: { correlationId: "corr-ssk-2fa" }
  });
}

/** The decisions the chokepoint logged for one account and one SSK permission. */
async function decisions(actor: Actor, activityCode: string, action: string) {
  return (await admin()`
    SELECT decision, matched_policy FROM awcms_abac_decision_logs
    WHERE tenant_id = ${tenantId} AND tenant_user_id = ${actor.userId}
      AND module_key = 'ssk' AND activity_code = ${activityCode}
      AND action = ${action}
    ORDER BY created_at
  `) as { decision: string; matched_policy: string | null }[];
}

/** What a screen reads to decide whether to show the notice, for the controls of that screen. */
const lacksFactor = (actor: Actor, screenKeys: readonly string[]) =>
  withTenantOrThrow(getHandlerDatabaseClient(), tenantId, (tx) =>
    lacksRequiredSecondFactor(
      tx,
      {
        tenantId,
        identityId: actor.identityId,
        permissions: actor.permissions
      },
      screenKeys
    )
  );

type Fixture = {
  admin: Actor;
  official: Actor;
  operator: Actor;
  employee: Actor;
  newOffice: string;
};

let fx: Fixture;

async function seedFixture(): Promise<Fixture> {
  const dinas = await seedOffice("d0", null);
  const newOffice = await seedOffice("newpkm", dinas);
  const adminActor = await seedActor(
    "admin",
    "ssk_admin_lembaga",
    ADMIN_KEYS,
    "Admin Contoh 01",
    dinas
  );

  // The guard trigger derives the level and the institution of the top unit.
  await admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${dinas}, ${dinas}, 'dinas', 'dinas', 'DNS', ${adminActor.userId})
  `;

  return {
    admin: adminActor,
    official: await seedActor(
      "official",
      "ssk_pejabat",
      OFFICIAL_KEYS,
      "Pejabat Contoh 01",
      dinas
    ),
    operator: await seedActor(
      "operator",
      "ssk_operator_surat",
      OPERATOR_KEYS,
      "Operator Contoh 01",
      dinas
    ),
    employee: await seedActor(
      "employee",
      "ssk_pegawai",
      EMPLOYEE_KEYS,
      "Pegawai Contoh 01",
      dinas
    ),
    newOffice
  };
}

suite(
  "ssk second factor of officials and institution administrators (OD-11, REQ-077)",
  () => {
    beforeAll(async () => {
      handlerReady = await ensureHandlerDatabaseReady();

      if (!handlerReady) {
        return;
      }

      await resetHandlerDatabase();

      // Enrolment is available, as on a deployment that follows the runbook. With
      // the flag off the refusal keeps its code and names another reason
      // (`enrolment_unavailable`), which the platform's own suite covers.
      savedMfaEnabled = process.env.AUTH_MFA_ENABLED;
      process.env.AUTH_MFA_ENABLED = "true";

      const setup = await invoke<{ data: { tenantId: string } }>(
        setupInitialize,
        {
          method: "POST",
          path: "/api/v1/setup/initialize",
          headers: { "content-type": "application/json" },
          body: {
            tenantName: "SSK Co",
            tenantCode: "ssk-co",
            officeCode: "hq",
            officeName: "HQ",
            ownerLoginIdentifier: "ssk-owner@example.test",
            ownerPassword: OWNER_PASSWORD,
            ownerDisplayName: "Owner"
          },
          cookies: createCookieJar()
        }
      );

      expect(setup.status).toBe(200);
      tenantId = setup.body.data.tenantId;
      fx = await seedFixture();
    });

    afterAll(async () => {
      if (savedMfaEnabled === undefined) delete process.env.AUTH_MFA_ENABLED;
      else process.env.AUTH_MFA_ENABLED = savedMfaEnabled;

      await teardownHandlerDatabase();
    });

    test("TST-077-1: an official without a factor is refused on the queue and on a decision, and may still read", async () => {
      if (!handlerReady) return;

      const queue = await call(
        listTasks,
        "GET",
        "/api/v1/ssk/approval-tasks",
        fx.official.token
      );

      expect(queue.status).toBe(403);
      expect(queue.body.error?.code).toBe("MFA_ENROLMENT_REQUIRED");
      expect(queue.body.error?.details).toMatchObject({
        reason: "not_enrolled"
      });

      const taskId = randomUUID();
      const decision = await call(
        decideTask,
        "POST",
        `/api/v1/ssk/approval-tasks/${taskId}/decisions`,
        fx.official.token,
        {
          params: { taskId },
          body: { decision: "approve", contentSha256: "0".repeat(64) }
        }
      );

      expect(decision.status).toBe(403);
      expect(decision.body.error?.code).toBe("MFA_ENROLMENT_REQUIRED");

      // The refusal is a decision of the chokepoint, logged under its own policy name.
      const logged = await decisions(fx.official, "duty_decisions", "approve");

      expect(logged.length).toBeGreaterThanOrEqual(2);
      for (const row of logged) {
        expect(row).toEqual({
          decision: "deny",
          matched_policy: MFA_ENROLMENT_REQUIRED_POLICY
        });
      }

      // What the account holds without the flag is untouched.
      const units = await call(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        fx.official.token
      );

      expect(units.status).toBe(200);
      expect(await lacksFactor(fx.official, HOME_SCREEN_KEYS)).toBe(true);
      // The unit screen hides nothing of an official's: no notice there.
      expect(await lacksFactor(fx.official, UNIT_SCREEN_KEYS)).toBe(false);
    });

    test("TST-077-1: the same official with a factor opens the queue", async () => {
      if (!handlerReady) return;
      await enrol(fx.official);

      const queue = await call<{ items: unknown[] }>(
        listTasks,
        "GET",
        "/api/v1/ssk/approval-tasks",
        fx.official.token
      );

      expect(queue.status).toBe(200);
      expect(queue.body.data?.items).toEqual([]);
      expect(await lacksFactor(fx.official, HOME_SCREEN_KEYS)).toBe(false);

      // Losing the factor (an administrator's reset) closes the queue again at once.
      expect(
        await disableSecondFactor(admin(), tenantId, fx.official.userId)
      ).toBe(1);

      const again = await call(
        listTasks,
        "GET",
        "/api/v1/ssk/approval-tasks",
        fx.official.token
      );

      expect(again.status).toBe(403);
      expect(again.body.error?.code).toBe("MFA_ENROLMENT_REQUIRED");
    });

    test("TST-077-2: an institution administrator registers a unit with a factor, and is refused without one", async () => {
      if (!handlerReady) return;
      const body = {
        officeId: fx.newOffice,
        unitKind: "puskesmas",
        orgLevel: "puskesmas",
        letterCode: "PKM-X"
      };

      const refused = await call(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.admin.token,
        { body }
      );

      expect(refused.status).toBe(403);
      expect(refused.body.error?.code).toBe("MFA_ENROLMENT_REQUIRED");
      expect(await lacksFactor(fx.admin, UNIT_SCREEN_KEYS)).toBe(true);
      expect(await lacksFactor(fx.admin, HOME_SCREEN_KEYS)).toBe(false);

      const rows = (await admin()`
      SELECT count(*)::int AS n FROM awcms_ssk_units
      WHERE tenant_id = ${tenantId} AND office_id = ${fx.newOffice}
    `) as { n: number }[];

      expect(rows[0]!.n).toBe(0);

      await enrol(fx.admin);

      const created = await call<{ letterCode: string }>(
        createUnit,
        "POST",
        "/api/v1/ssk/units",
        fx.admin.token,
        { body }
      );

      expect(created.status).toBe(201);
      expect(created.body.data?.letterCode).toBe("PKM-X");
      expect(await lacksFactor(fx.admin, UNIT_SCREEN_KEYS)).toBe(false);
    });

    test("TST-077-3: an operator and an employee without a factor are not asked for one", async () => {
      if (!handlerReady) return;

      // `ssk.documents.publish` is the operator's own key. The order does not exist,
      // so the answer is the handler's 404: the request passed the chokepoint.
      const dutyOrderId = randomUUID();
      const issue = await call(
        issueDocuments,
        "POST",
        `/api/v1/ssk/duty-orders/${dutyOrderId}/documents`,
        fx.operator.token,
        {
          params: { dutyOrderId },
          body: { datedOn: "2027-02-08", rowVersion: 1 }
        }
      );

      expect(issue.status).toBe(404);
      expect(issue.body.error?.code).toBe("NOT_FOUND");
      expect(
        (await decisions(fx.operator, "documents", "publish")).map(
          (row) => row.decision
        )
      ).toEqual(["allow"]);
      expect(await lacksFactor(fx.operator, HOME_SCREEN_KEYS)).toBe(false);
      expect(await lacksFactor(fx.operator, UNIT_SCREEN_KEYS)).toBe(false);

      const units = await call(
        listUnits,
        "GET",
        "/api/v1/ssk/units",
        fx.employee.token
      );

      expect(units.status).toBe(200);
      expect(await lacksFactor(fx.employee, HOME_SCREEN_KEYS)).toBe(false);
      expect(await lacksFactor(fx.employee, UNIT_SCREEN_KEYS)).toBe(false);
    });
  }
);
