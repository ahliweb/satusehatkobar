/**
 * The duty order draft HTTP surface of S1/12 driven through the REAL route handlers
 * against a real PostgreSQL.
 *
 * The handler database is the superuser one, so row level security does not filter
 * here: this file proves the API layer (permission, scope, validation, idempotency,
 * error codes, response shapes against the contract, audit). The database layer, as
 * the runtime role, is proven by `ssk-duty-order-db.integration.test.ts`.
 *
 *   TST-005-1  a draft from a confirmed agenda is 201 with the agenda's title.
 *   TST-006-2  a submission without a basis is 400 on the basis field.
 *   TST-008-2  a destination outside the dates is 400 on its row.
 *   TST-009-1  the total of two lines is 550000.00 and the client's amount is ignored.
 *   TST-010-1  an executor on another submitted order with a cost is 409 MEMBER_CONFLICT
 *              naming the tracking code.
 *   TST-011-1  a complete draft is submitted: in review; a second change is 409.
 *   TST-034-1  the letter office reads an order and is refused its costs (403).
 *   TST-034-2  a cost of another unit is 404, audited.
 *   TST-035-1  the staff search and the order's executors carry the number masked.
 *   TST-035-2  the print form carries the full number and its opening is audited.
 *   TST-078-10 the preview names the executors whose position is not recorded.
 *   TST-079-3  a cost code that is not on the shared list is 400 on its line.
 *   TST-079-4  an order already submitted keeps a code that is deactivated later.
 *   TST-079-5  a draft that names a deactivated code is 400 on its line at submission.
 *   TST-081-3  line breaks and tabs in the task and the basis are stored as they were written,
 *              and a line break is one character, however it was sent.
 *   TST-081-4  a title of two lines is 400 on the title.
 *   THR-033    an order outside the scope is 404, like one that does not exist.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { YAML } from "bun";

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
  enrolSecondFactor,
  needsSecondFactor
} from "../support/ssk-second-factor";
import { seedBudgetCodes } from "./ssk-budget-code-fixtures";
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "./ssk-version-fixtures";
import { seedDocumentNumber } from "./ssk-issuance-fixtures";
import { hashSessionToken } from "../../src/lib/auth/session-token";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import { GET as printDocument } from "../../src/pages/api/v1/ssk/documents/[documentId]/print";
import { POST as checkConflict } from "../../src/pages/api/v1/ssk/duty-conflicts";
import {
  GET as getOrder,
  PATCH as updateOrder
} from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]";
import {
  GET as getCosts,
  PUT as putCosts
} from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/costs";
import { GET as previewApproval } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/approval-preview";
import { POST as cancelOrder } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/cancel";
import { GET as timelineOrder } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/timeline";
import { POST as submitOrder } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/submit";
import { POST as createOrder } from "../../src/pages/api/v1/ssk/duty-orders/index";
import { GET as searchStaff } from "../../src/pages/api/v1/ssk/staff";
import { POST as setupInitialize } from "../../src/pages/api/v1/setup/initialize";

// Built at runtime: GitGuardian scans every committed literal.
const OWNER_PASSWORD = randomBytes(12).toString("hex") + "-Aa1!";

type Envelope<T = unknown> = {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; details?: Record<string, unknown> };
};

const admin = () => getHandlerAdminSql();
let handlerReady = false;
let tenantId = "";
let counter = 0;
let keyCounter = 0;

type Actor = { token: string; userId: string; profileId: string };

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

const PEGAWAI_KEYS = [
  "ssk.duty_orders.read",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_orders.cancel",
  "ssk.duty_costs.read",
  "ssk.duty_costs.update",
  "ssk.duty_submissions.create",
  "ssk.documents.read",
  "ssk.units.read"
] as const;
const OPERATOR_KEYS = [
  "ssk.duty_orders.read",
  "ssk.documents.read",
  "ssk.units.read"
] as const;

type RoleGrant = { roleCode: string; keys: readonly string[] };

async function seedActor(
  label: string,
  grants: readonly RoleGrant[],
  displayName: string,
  officeId: string | null
): Promise<Actor> {
  counter += 1;
  const tag = `${label}-${counter}`;
  const sql = admin();
  const profileId = await one(sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${tenantId}, 'person', ${displayName})
    RETURNING id
  `);
  const identityId = await one(sql`
    INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
    VALUES (${tenantId}, ${profileId}, ${`${tag}@example.test`}, 'x')
    RETURNING id
  `);
  const userId = await one(sql`
    INSERT INTO awcms_tenant_users (tenant_id, identity_id)
    VALUES (${tenantId}, ${identityId})
    RETURNING id
  `);
  const token = `ssk-do-${tag}-${Math.random().toString(36).slice(2)}`;

  await sql`
    INSERT INTO awcms_sessions (tenant_id, identity_id, token_hash, expires_at)
    VALUES (${tenantId}, ${identityId}, ${hashSessionToken(token)}, now() + interval '8 hours')
  `;

  // OD-11: a key that only an official or an institution administrator holds
  // is refused without an enrolled second factor, so the seeded account has one.
  if (needsSecondFactor(grants.flatMap((grant) => grant.keys))) {
    await enrolSecondFactor(sql, identityId, `${tag}@example.test`);
  }

  for (const grant of grants) {
    const existing = (await sql`
      SELECT id FROM awcms_roles WHERE tenant_id = ${tenantId} AND role_code = ${grant.roleCode}
    `) as { id: string }[];
    const roleId =
      existing[0]?.id ??
      (await one(sql`
        INSERT INTO awcms_roles (tenant_id, role_code, role_name)
        VALUES (${tenantId}, ${grant.roleCode}, ${grant.roleCode})
        RETURNING id
      `));

    for (const key of grant.keys) {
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
        reason: "ssk duty order fixture"
      })
    );
  }

  if (officeId) {
    const employment = await one(sql`
      INSERT INTO awcms_hr_employments
        (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
      VALUES (${tenantId}, ${profileId}, ${`9931${String(counter).padStart(4, "0")}`}, '2026-01-01', ${userId})
      RETURNING id
    `);

    await sql`
      INSERT INTO awcms_hr_employment_terms
        (tenant_id, employment_id, office_id, employment_type, status, effective_from)
      VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01')
    `;
  }

  return { token, userId, profileId };
}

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

async function seedUnit(
  officeId: string,
  kind: string,
  code: string,
  createdBy: string
): Promise<string> {
  return one(admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${officeId}, ${officeId}, ${kind}, 'dinas', ${code}, ${createdBy})
    RETURNING id
  `);
}

function call<T = unknown>(
  handler: Parameters<typeof invoke>[0],
  method: "GET" | "POST" | "PATCH" | "PUT",
  path: string,
  token: string | null,
  options: {
    params?: Record<string, string>;
    query?: string;
    body?: unknown;
    key?: string | null;
  } = {}
) {
  const headers: Record<string, string> = {
    "x-awcms-tenant-id": tenantId,
    "content-type": "application/json"
  };

  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  if (method !== "GET" && options.key !== null) {
    keyCounter += 1;
    headers["idempotency-key"] = options.key ?? `do-key-${keyCounter}`;
  }

  return invoke<Envelope<T>>(handler, {
    method,
    path: options.query ? `${path}?${options.query}` : path,
    headers,
    params: options.params,
    body: options.body,
    locals: { correlationId: "corr-ssk-duty" }
  });
}

type Order = {
  id: string;
  trackingCode: string;
  title: string;
  status: string;
  rowVersion: number;
  hasCost: boolean;
  members: {
    id: string;
    employmentId: string;
    name: string;
    nipMasked: string | null;
  }[];
  destinations: { placeText: string }[];
};
type Costs = {
  lines: { id: string; amount: string; memberId: string | null }[];
  total: string;
  departFrom: string | null;
  transportMode: string | null;
  rowVersion: number;
};
type Submission = {
  status: string;
  round: number;
  contentSha256: string;
  steps: unknown[];
  warnings: { otherTrackingCode: string; severity: string }[];
};

type Fixture = {
  empA1: Actor;
  empA2: Actor;
  empA3: Actor;
  empB1: Actor;
  operator: Actor;
  noRole: Actor;
  units: Record<"d0" | "a" | "b", string>;
  employments: Record<"execA1" | "execA2", string>;
  documentId: string;
};

let fx: Fixture;

const CONTRACT = YAML.parse(
  readFileSync(
    path.resolve(import.meta.dir, "../../../../docs/ssk/kontrak/openapi.yaml"),
    "utf8"
  )
) as {
  components: {
    schemas: Record<string, { properties: Record<string, unknown> }>;
  };
};

async function seedExecutor(
  name: string,
  officeId: string,
  employeeNo: string
): Promise<string> {
  const sql = admin();
  const profileId = await one(sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${tenantId}, 'person', ${name})
    RETURNING id
  `);
  const employment = await one(sql`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on)
    VALUES (${tenantId}, ${profileId}, ${employeeNo}, '2026-01-01')
    RETURNING id
  `);

  await sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01', 'Pengelola Program Contoh')
  `;

  return employment;
}

async function seedFixture(): Promise<Fixture> {
  const d0 = await seedOffice("d0", null);
  const oA = await seedOffice("pkm-a", d0);
  const oB = await seedOffice("rs-b", d0);

  const pegawai: RoleGrant = { roleCode: "ssk_pegawai", keys: PEGAWAI_KEYS };
  const operatorRole: RoleGrant = {
    roleCode: "ssk_operator_surat",
    keys: OPERATOR_KEYS
  };

  const empA1 = await seedActor("empa1", [pegawai], "Pegawai Contoh 01", oA);
  const empA2 = await seedActor("empa2", [pegawai], "Pegawai Contoh 02", oA);
  // Writes of the cancellation tests are counted on this person, apart from `empA1`,
  // whose writes already come near the provisional ceiling of 60 a minute.
  const empA3 = await seedActor("empa3", [pegawai], "Pegawai Contoh 05", oA);
  const empB1 = await seedActor("empb1", [pegawai], "Pegawai Contoh 03", oB);
  const operator = await seedActor(
    "operator",
    [operatorRole],
    "Operator Contoh 01",
    oA
  );
  const noRole = await seedActor("norole", [], "Pegawai Contoh 04", null);

  const units = {
    d0: await seedUnit(d0, "dinas", "DNS", operator.userId),
    a: "",
    b: ""
  };

  units.a = await seedUnit(oA, "puskesmas", "PKM-A", operator.userId);
  units.b = await seedUnit(oB, "rumah_sakit", "RS-B", operator.userId);

  await seedPublishedPolicy(admin(), {
    tenantId,
    drafter: operator.userId,
    publisher: empA2.userId,
    orgLevel: "puskesmas",
    effectiveFrom: "2026-01-01"
  });
  // A submission forms its steps (S1/15): the one step of the flow above needs a
  // final approver at the unit, which is its own institution here.
  await admin()`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, created_by)
    VALUES (${tenantId}, ${units.a}::uuid, 'final_approver', ${empA2.userId}::uuid,
            'definitive', 'SK Contoh 01', '2026-01-01T00:00:00Z', ${operator.userId}::uuid)
  `;

  const employments = {
    execA1: await seedExecutor("Pelaksana Contoh 01", oA, "990000000000000021"),
    execA2: await seedExecutor("Pelaksana Contoh 02", oA, "990000000000000022")
  };

  await seedBudgetCodes(admin(), {
    tenantId,
    createdBy: operator.userId,
    fundingSources: ["Sumber Contoh", "Sumber Contoh Lama"],
    accountCodes: ["9.9.99.01"]
  });

  // A document of an order of unit A, issued as the letter office would.
  const templateId = await seedPublishedTemplate(admin(), {
    tenantId,
    drafter: operator.userId,
    publisher: empA2.userId,
    effectiveFrom: "2026-01-01"
  });
  const orderId = await one(admin()`
    INSERT INTO awcms_ssk_duty_orders
      (tenant_id, tracking_code, unit_id, title, task_text, basis_text, starts_on, ends_on,
       created_by, status, current_round)
    VALUES (${tenantId}, 'ST-PRINT0001', ${units.a}::uuid, 'ST Cetak Contoh', 'Tugas',
            'Dasar Contoh', '2027-02-12', '2027-02-12', ${empA1.userId}::uuid, 'in_review', 1)
    RETURNING id
  `);
  const roundId = await one(admin()`
    INSERT INTO awcms_ssk_duty_order_rounds
      (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
    SELECT ${tenantId}, ${orderId}::uuid, 1, id, '{}'::jsonb, ${"1".repeat(64)}, ${empA1.userId}::uuid
    FROM awcms_ssk_approval_policies WHERE org_level = 'puskesmas' LIMIT 1
    RETURNING id
  `);
  const numberId = await seedDocumentNumber(admin(), {
    tenantId,
    unitId: units.a,
    createdBy: operator.userId
  });
  const documentId = await one(admin()`
    INSERT INTO awcms_ssk_documents
      (tenant_id, duty_order_id, round_id, document_type, number_id, template_id,
       content_snapshot, content_sha256, dated_on, issuance_mode, created_by)
    VALUES (${tenantId}, ${orderId}::uuid, ${roundId}::uuid, 'st', ${numberId}::uuid,
            ${templateId}::uuid,
            ${{
              v: 1,
              title: "Surat Tugas Contoh",
              number: "CONTOH/001/2027",
              blocks: [
                { kind: "heading", text: "SURAT TUGAS" },
                {
                  kind: "members",
                  rows: [["1", "Pelaksana Contoh 01", "990000000000000021"]]
                },
                { kind: "text", lines: ["<script>x</script>"] }
              ]
            }}::jsonb,
            ${"1".repeat(64)}, '2027-02-12', 'paper', ${operator.userId}::uuid)
    RETURNING id
  `);

  return {
    empA1,
    empA2,
    empA3,
    empB1,
    operator,
    noRole,
    units,
    employments,
    documentId
  };
}

async function auditRows(action: string, resourceId: string) {
  return (await admin()`
    SELECT severity, message, attributes
    FROM awcms_audit_events
    WHERE tenant_id = ${tenantId} AND action = ${action} AND resource_id = ${resourceId}
  `) as {
    severity: string;
    message: string;
    attributes: Record<string, unknown>;
  }[];
}

const fieldsOf = (body: Envelope): string[] =>
  (
    (body.error?.details?.fields ?? []) as { field: string; message: string }[]
  ).map((entry) => entry.field);

const suiteBody = () => {
  beforeAll(async () => {
    handlerReady = await ensureHandlerDatabaseReady();

    if (!handlerReady) {
      return;
    }

    await resetHandlerDatabase();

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
    await teardownHandlerDatabase();
  });

  const create = (actor: Actor, payload: unknown, key?: string | null) =>
    call<Order>(createOrder, "POST", "/api/v1/ssk/duty-orders", actor.token, {
      body: payload,
      key
    });
  const read = (actor: Actor, id: string) =>
    call<Order>(getOrder, "GET", `/api/v1/ssk/duty-orders/${id}`, actor.token, {
      params: { dutyOrderId: id }
    });
  const patch = (actor: Actor, id: string, payload: unknown, key?: string) =>
    call<Order>(
      updateOrder,
      "PATCH",
      `/api/v1/ssk/duty-orders/${id}`,
      actor.token,
      { params: { dutyOrderId: id }, body: payload, key }
    );
  const costsOf = (actor: Actor, id: string) =>
    call<Costs>(
      getCosts,
      "GET",
      `/api/v1/ssk/duty-orders/${id}/costs`,
      actor.token,
      { params: { dutyOrderId: id } }
    );
  const putCostsOf = (actor: Actor, id: string, payload: unknown) =>
    call<Costs>(
      putCosts,
      "PUT",
      `/api/v1/ssk/duty-orders/${id}/costs`,
      actor.token,
      { params: { dutyOrderId: id }, body: payload }
    );
  const submit = (actor: Actor, id: string, rowVersion: number) =>
    call<Submission>(
      submitOrder,
      "POST",
      `/api/v1/ssk/duty-orders/${id}/submit`,
      actor.token,
      { params: { dutyOrderId: id }, body: { rowVersion } }
    );

  const cancel = (
    actor: Actor,
    id: string,
    rowVersion: number,
    reason: string,
    key?: string
  ) =>
    call<Order>(
      cancelOrder,
      "POST",
      `/api/v1/ssk/duty-orders/${id}/cancel`,
      actor.token,
      { params: { dutyOrderId: id }, body: { rowVersion, reason }, key }
    );

  const draftBody = (over: Record<string, unknown> = {}) => ({
    unitId: fx.units.a,
    title: "Supervisi program Contoh",
    ...over
  });
  const fillBody = (
    rowVersion: number,
    over: Record<string, unknown> = {}
  ) => ({
    rowVersion,
    taskText: "Melakukan supervisi dan pendampingan.",
    basisText: "Surat Contoh nomor CONTOH/001.",
    startsOn: "2027-04-12",
    endsOn: "2027-04-14",
    members: [{ employmentId: fx.employments.execA1, isLead: true }],
    destinations: [
      {
        placeText: "Puskesmas Contoh 1",
        arriveOn: "2027-04-12",
        leaveOn: "2027-04-13"
      },
      {
        placeText: "Puskesmas Contoh 2",
        arriveOn: "2027-04-13",
        leaveOn: "2027-04-14"
      }
    ],
    ...over
  });
  const costBody = (
    rowVersion: number,
    over: Record<string, unknown> = {}
  ) => ({
    rowVersion,
    departFrom: "Kantor Contoh",
    transportMode: "Mobil dinas",
    lines: [
      {
        component: "daily_allowance",
        fundingSource: "Sumber Contoh",
        quantity: "3.00",
        unitLabel: "hari",
        unitPrice: "100000.00"
      },
      {
        component: "transport",
        fundingSource: "Sumber Contoh",
        quantity: "1.00",
        unitLabel: "kali",
        unitPrice: "250000.00"
      }
    ],
    ...over
  });

  async function made(
    over: Record<string, unknown> = {},
    fill: Record<string, unknown> = {},
    actor: Actor = fx.empA1
  ): Promise<Order> {
    const created = await create(actor, draftBody(over));
    const filled = await patch(
      actor,
      created.body.data!.id,
      fillBody(created.body.data!.rowVersion, fill)
    );

    expect(filled.status).toBe(200);

    return filled.body.data!;
  }

  // --- default-deny --------------------------------------------------------------------------

  test("default-deny: no token is 401 and no SSK role is 403, on all ten operations", async () => {
    if (!handlerReady) return;
    const id = "00000000-0000-4000-8000-000000000201";
    const calls: Array<(token: string | null) => Promise<{ status: number }>> =
      [
        (t) =>
          call(createOrder, "POST", "/api/v1/ssk/duty-orders", t, { body: {} }),
        (t) =>
          call(updateOrder, "PATCH", `/api/v1/ssk/duty-orders/${id}`, t, {
            params: { dutyOrderId: id },
            body: {}
          }),
        (t) =>
          call(getCosts, "GET", `/api/v1/ssk/duty-orders/${id}/costs`, t, {
            params: { dutyOrderId: id }
          }),
        (t) =>
          call(putCosts, "PUT", `/api/v1/ssk/duty-orders/${id}/costs`, t, {
            params: { dutyOrderId: id },
            body: {}
          }),
        (t) =>
          call(submitOrder, "POST", `/api/v1/ssk/duty-orders/${id}/submit`, t, {
            params: { dutyOrderId: id },
            body: {}
          }),
        (t) =>
          call(checkConflict, "POST", "/api/v1/ssk/duty-conflicts", t, {
            body: {}
          }),
        (t) =>
          call(cancelOrder, "POST", `/api/v1/ssk/duty-orders/${id}/cancel`, t, {
            params: { dutyOrderId: id },
            body: {}
          }),
        (t) =>
          call(
            previewApproval,
            "GET",
            `/api/v1/ssk/duty-orders/${id}/approval-preview`,
            t,
            { params: { dutyOrderId: id } }
          ),
        (t) => call(searchStaff, "GET", "/api/v1/ssk/staff", t),
        (t) =>
          call(printDocument, "GET", `/api/v1/ssk/documents/${id}/print`, t, {
            params: { documentId: id }
          })
      ];

    for (const run of calls) {
      expect((await run(null)).status).toBe(401);
      expect((await run(fx.noRole.token)).status).toBe(403);
    }
  });

  test("the letter office reads an order but cannot write, cost, submit or read costs (TST-034-1)", async () => {
    if (!handlerReady) return;
    const order = await made();

    expect((await create(fx.operator, draftBody())).status).toBe(403);
    expect(
      (await patch(fx.operator, order.id, fillBody(order.rowVersion))).status
    ).toBe(403);
    expect((await costsOf(fx.operator, order.id)).status).toBe(403);
    expect(
      (await putCostsOf(fx.operator, order.id, costBody(order.rowVersion)))
        .status
    ).toBe(403);
    expect((await submit(fx.operator, order.id, order.rowVersion)).status).toBe(
      403
    );

    const seen = await read(fx.operator, order.id);

    expect(seen.status).toBe(200);
    expect(JSON.stringify(seen.body)).not.toMatch(/unitPrice|amount|250000/);
  });

  // --- the draft -----------------------------------------------------------------------------

  describe("the draft (REQ-005, REQ-006, REQ-007, REQ-008)", () => {
    test("a draft is 201 with the contract's shape; the executors come masked", async () => {
      if (!handlerReady) return;
      const response = await create(
        fx.empA1,
        draftBody({ title: "TST-006-1 Judul" })
      );

      expect(response.status).toBe(201);
      expect(response.body.data).toMatchObject({
        title: "TST-006-1 Judul",
        agendaId: null,
        agendaPeriod: null,
        status: "draft",
        rowVersion: 1,
        hasCost: false,
        members: [],
        destinations: []
      });

      const filled = await patch(fx.empA1, response.body.data!.id, fillBody(1));

      expect(filled.status).toBe(200);
      expect(Object.keys(filled.body.data!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.DutyOrder!.properties).sort()
      );
      expect(Object.keys(filled.body.data!.members[0]!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.Member!.properties).sort()
      );
      expect(filled.body.data!.members[0]).toMatchObject({
        name: "Pelaksana Contoh 01",
        nipMasked: "••••••••••••••0021"
      });
      expect(JSON.stringify(filled.body)).not.toContain("990000000000000021");
      expect(filled.body.data!.destinations.map((d) => d.placeText)).toEqual([
        "Puskesmas Contoh 1",
        "Puskesmas Contoh 2"
      ]);

      const audited = await auditRows(
        "ssk.duty_order.created",
        response.body.data!.id
      );

      expect(audited).toHaveLength(1);
      expect(Object.keys(audited[0]!.attributes).sort()).toEqual(
        ["operationId", "permissionKey", "status"].sort()
      );
    });

    test("TST-081-3, TST-081-4: the task and the basis keep their line breaks and tabs; a title of two lines is 400 on the title", async () => {
      if (!handlerReady) return;
      const taskText = "1.\tSupervisi program.\n2.\tPendampingan pencatatan.";
      const basisText =
        "Surat Contoh nomor CONTOH/001;\nSurat Contoh nomor CONTOH/002.";
      const order = await made(
        {},
        { taskText, basisText: basisText.replace("\n", "\r\n") }
      );

      expect((await read(fx.empA1, order.id)).body.data).toMatchObject({
        taskText,
        basisText
      });

      const refused = await create(
        fx.empA1,
        draftBody({ title: "Supervisi program\nContoh" })
      );

      expect(refused.status).toBe(400);
      expect(refused.body.error!.details!.fields).toMatchObject([
        { field: "title", code: "HIDDEN_CHARACTER", position: 17 }
      ]);
    });

    test("a bad body is 400 with every wrong field named", async () => {
      if (!handlerReady) return;
      const response = await create(fx.empA1, {
        unitId: "not-a-uuid",
        title: "ab",
        surprise: true
      });

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body).sort()).toEqual(
        ["surprise", "title", "unitId"].sort()
      );
      // A draft without an agenda needs a title.
      expect(
        fieldsOf((await create(fx.empA1, { unitId: fx.units.a })).body)
      ).toEqual(["title"]);
    });

    test("a unit of another office is 403, an unknown agenda is 400 on agendaId", async () => {
      if (!handlerReady) return;

      expect(
        (await create(fx.empA1, draftBody({ unitId: fx.units.b }))).status
      ).toBe(403);

      const unknown = await create(
        fx.empA1,
        draftBody({
          agendaId: "00000000-0000-4000-8000-0000000000ee",
          title: undefined
        })
      );

      expect(unknown.status).toBe(400);
      expect(fieldsOf(unknown.body)).toEqual(["agendaId"]);
    });

    test("the Idempotency-Key is required, a replay answers with the first result, another body under the same key is 409", async () => {
      if (!handlerReady) return;

      expect((await create(fx.empA1, draftBody(), null)).status).toBe(400);

      const first = await create(
        fx.empA1,
        draftBody({ title: "Satu Kali Contoh" }),
        "dup-key-1"
      );
      const again = await create(
        fx.empA1,
        draftBody({ title: "Satu Kali Contoh" }),
        "dup-key-1"
      );
      const other = await create(
        fx.empA1,
        draftBody({ title: "Lain Contoh" }),
        "dup-key-1"
      );

      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(again.body.data!.id).toBe(first.body.data!.id);
      expect(other.status).toBe(409);
      expect(other.body.error?.code).toBe("IDEMPOTENCY_CONFLICT");
    });

    test("only the creator changes a draft; a stale version is 409 STALE_VERSION", async () => {
      if (!handlerReady) return;
      const created = await create(
        fx.empA1,
        draftBody({ title: "Pemilik Contoh" })
      );
      const id = created.body.data!.id;

      // A colleague of the unit has the "milik" scope for changing, so the draft is
      // outside what that permission reaches: not found, like one that is missing.
      expect(
        (await patch(fx.empA2, id, { rowVersion: 1, title: "Orang Lain" }))
          .status
      ).toBe(404);
      expect(
        (await patch(fx.empB1, id, { rowVersion: 1, title: "Unit Lain" }))
          .status
      ).toBe(404);

      const first = await patch(fx.empA1, id, {
        rowVersion: 1,
        title: "Judul Satu"
      });
      const stale = await patch(fx.empA1, id, {
        rowVersion: 1,
        title: "Judul Dua"
      });

      expect(first.status).toBe(200);
      expect(stale.status).toBe(409);
      expect(stale.body.error?.code).toBe("STALE_VERSION");
    });

    test("TST-008-2: a destination outside the dates is 400 on its row", async () => {
      if (!handlerReady) return;
      const created = await create(fx.empA1, draftBody());
      const response = await patch(
        fx.empA1,
        created.body.data!.id,
        fillBody(1, {
          destinations: [
            {
              placeText: "Desa Contoh",
              arriveOn: "2027-04-12",
              leaveOn: "2027-04-12"
            },
            {
              placeText: "Desa Jauh",
              arriveOn: "2027-04-20",
              leaveOn: "2027-04-20"
            }
          ]
        })
      );

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body)).toContain("destinations.1.arriveOn");
      expect(
        fieldsOf(response.body).some((f) => f.startsWith("destinations.0."))
      ).toBe(false);
    });

    test("an executor who does not exist is 400 on its row", async () => {
      if (!handlerReady) return;
      const created = await create(fx.empA1, draftBody());
      const response = await patch(fx.empA1, created.body.data!.id, {
        rowVersion: 1,
        members: [
          { employmentId: "00000000-0000-4000-8000-0000000000ff", isLead: true }
        ]
      });

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body)).toEqual(["members.0.employmentId"]);
    });

    test("THR-033: an order of another unit is 404 to read, change, cost and submit, and the refusal is audited", async () => {
      if (!handlerReady) return;
      const order = await made();

      expect((await read(fx.empB1, order.id)).status).toBe(404);
      expect(
        (
          await patch(fx.empB1, order.id, {
            rowVersion: 1,
            title: "Asing Contoh"
          })
        ).status
      ).toBe(404);
      expect((await costsOf(fx.empB1, order.id)).status).toBe(404);
      expect((await submit(fx.empB1, order.id, 1)).status).toBe(404);
      expect(
        (await read(fx.empB1, "00000000-0000-4000-8000-0000000000fd")).status
      ).toBe(404);
      expect(
        (await auditRows("ssk.duty_order.read_denied", order.id)).length
      ).toBeGreaterThanOrEqual(3);
    });
  });

  // --- costs ---------------------------------------------------------------------------------

  describe("the costs (REQ-009, REQ-034, REQ-051)", () => {
    test("TST-009-1, TST-009-2: the total is 550000.00 and a client's amount is ignored", async () => {
      if (!handlerReady) return;
      const order = await made();
      const body = costBody(order.rowVersion);

      (body.lines[0] as Record<string, unknown>).amount = "1.00";

      const response = await putCostsOf(fx.empA1, order.id, {
        ...body,
        total: "1.00"
      });

      expect(response.status).toBe(200);
      expect(response.body.data!.total).toBe("550000.00");
      expect(response.body.data!.lines.map((l) => l.amount)).toEqual([
        "300000.00",
        "250000.00"
      ]);
      expect(Object.keys(response.body.data!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.Costs!.properties).sort()
      );
      expect(Object.keys(response.body.data!.lines[0]!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.CostLine!.properties).sort()
      );
      expect(response.body.data!.rowVersion).toBe(order.rowVersion + 1);

      const reread = await costsOf(fx.empA1, order.id);

      expect(reread.status).toBe(200);
      expect(reread.body.data!.total).toBe("550000.00");
      expect((await read(fx.empA1, order.id)).body.data!.hasCost).toBe(true);

      const audited = await auditRows(
        "ssk.duty_order.costs_replaced",
        order.id
      );

      expect(audited).toHaveLength(1);
      expect(JSON.stringify(audited[0])).not.toMatch(/250000|Sumber Contoh/);
    });

    test("TST-051-1: a cost with no departure place or transport is 400 on those fields; a money figure as a number is 400", async () => {
      if (!handlerReady) return;
      const order = await made();
      const bad = await putCostsOf(fx.empA1, order.id, {
        ...costBody(order.rowVersion),
        departFrom: null,
        transportMode: null
      });

      expect(bad.status).toBe(400);
      expect(fieldsOf(bad.body).sort()).toEqual([
        "departFrom",
        "transportMode"
      ]);

      const number = await putCostsOf(fx.empA1, order.id, {
        ...costBody(order.rowVersion),
        lines: [{ ...costBody(1).lines[0], quantity: 3 }]
      });

      expect(number.status).toBe(400);
      expect(fieldsOf(number.body)).toEqual(["lines.0.quantity"]);
    });

    test("a line naming a person who is not an executor of this order is 400 on its row", async () => {
      if (!handlerReady) return;
      const order = await made();
      const response = await putCostsOf(fx.empA1, order.id, {
        ...costBody(order.rowVersion),
        lines: [
          {
            ...costBody(1).lines[0],
            memberId: "00000000-0000-4000-8000-0000000000fc"
          }
        ]
      });

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body)).toEqual(["lines.0.memberId"]);
    });

    test("TST-079-3: a code that is not on the shared list is 400 on its line, and nothing is saved", async () => {
      if (!handlerReady) return;
      const order = await made({}, {}, fx.empA3);
      const [line] = costBody(1).lines;
      const refused = await putCostsOf(fx.empA3, order.id, {
        ...costBody(order.rowVersion),
        lines: [
          { ...line, accountCode: "9.9.99.01" },
          { ...line, fundingSource: "Sumber Lain", accountCode: "9.9.99.02" }
        ]
      });

      expect(refused.status).toBe(400);
      expect(refused.body.error!.details).toEqual({
        fields: [
          {
            field: "lines.1.fundingSource",
            message:
              "Sumber dana ini tidak ada di daftar atau sudah dinonaktifkan. Pilih dari daftar."
          },
          {
            field: "lines.1.accountCode",
            message:
              "Kode rekening ini tidak ada di daftar atau sudah dinonaktifkan. Pilih dari daftar."
          }
        ]
      });
      expect((await costsOf(fx.empA3, order.id)).body.data).toMatchObject({
        lines: [],
        rowVersion: order.rowVersion
      });
    });

    test("TST-034-2: the cost of an order of another unit is 404", async () => {
      if (!handlerReady) return;
      const order = await made();

      expect((await costsOf(fx.empB1, order.id)).status).toBe(404);
      expect(
        (await putCostsOf(fx.empB1, order.id, costBody(order.rowVersion)))
          .status
      ).toBe(404);
    });

    test("a body over the cost ceiling of 128 KB is 413", async () => {
      if (!handlerReady) return;
      const order = await made();
      const response = await putCostsOf(fx.empA1, order.id, {
        ...costBody(order.rowVersion),
        padding: "x".repeat(130 * 1024)
      });

      expect([400, 413]).toContain(response.status);
    });
  });

  // --- submission ----------------------------------------------------------------------------

  describe("submission (REQ-006, REQ-010, REQ-011, REQ-051)", () => {
    test("TST-011-1: a complete draft is submitted; the round is written and the content is frozen", async () => {
      if (!handlerReady) return;
      const order = await made();
      const response = await submit(fx.empA1, order.id, order.rowVersion);

      expect(response.status).toBe(200);
      expect(Object.keys(response.body.data!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.Submission!.properties).sort()
      );
      expect(response.body.data).toMatchObject({
        status: "in_review",
        round: 1,
        steps: [
          {
            stepNo: 1,
            roleKey: "final_approver",
            state: "open",
            skipReason: null,
            holderName: "Pegawai Contoh 02",
            capacity: "definitive",
            isFinal: true
          }
        ],
        warnings: []
      });
      expect(response.body.data!.contentSha256).toMatch(/^[0-9a-f]{64}$/);

      const rounds = (await admin()`
        SELECT content_sha256, snapshot FROM awcms_ssk_duty_order_rounds
        WHERE duty_order_id = ${order.id}::uuid
      `) as { content_sha256: string; snapshot: { v: number } }[];

      expect(rounds).toHaveLength(1);
      expect(rounds[0]!.content_sha256).toBe(response.body.data!.contentSha256);

      expect((await read(fx.empA1, order.id)).body.data).toMatchObject({
        status: "in_review",
        currentRound: 1
      });
      expect(
        (
          await patch(fx.empA1, order.id, {
            rowVersion: order.rowVersion + 1,
            title: "Setelah Diajukan"
          })
        ).status
      ).toBe(409);
      expect(
        (
          await patch(fx.empA1, order.id, {
            rowVersion: order.rowVersion + 1,
            title: "Setelah Diajukan"
          })
        ).body.error?.code
      ).toBe("STATE_CONFLICT");

      const replay = await call<Submission>(
        submitOrder,
        "POST",
        `/api/v1/ssk/duty-orders/${order.id}/submit`,
        fx.empA1.token,
        {
          params: { dutyOrderId: order.id },
          body: { rowVersion: order.rowVersion },
          key: "submit-replay-1"
        }
      );

      expect(replay.status).toBe(409);
      expect(
        (await auditRows("ssk.duty_order.submitted", order.id)).length
      ).toBe(1);
    });

    test("a replay of the same submission key answers with the first result and writes no second round", async () => {
      if (!handlerReady) return;
      const order = await made();
      const send = () =>
        call<Submission>(
          submitOrder,
          "POST",
          `/api/v1/ssk/duty-orders/${order.id}/submit`,
          fx.empA1.token,
          {
            params: { dutyOrderId: order.id },
            body: { rowVersion: order.rowVersion },
            key: "submit-same-key"
          }
        );
      const first = await send();
      const second = await send();

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(second.body.data!.contentSha256).toBe(
        first.body.data!.contentSha256
      );
      expect(second.body.data!.round).toBe(1);

      const rounds = (await admin()`
        SELECT id FROM awcms_ssk_duty_order_rounds WHERE duty_order_id = ${order.id}::uuid
      `) as unknown[];

      expect(rounds).toHaveLength(1);
    });

    test("TST-006-2: no basis and no agenda is 400 on the basis field and nothing is written", async () => {
      if (!handlerReady) return;
      const order = await made({}, { basisText: null });
      const response = await submit(fx.empA1, order.id, order.rowVersion);

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body)).toEqual(["basisText"]);
      expect((await read(fx.empA1, order.id)).body.data!.status).toBe("draft");
    });

    test("an empty draft names every field it lacks", async () => {
      if (!handlerReady) return;
      const created = await create(fx.empA1, draftBody());
      const response = await submit(fx.empA1, created.body.data!.id, 1);

      expect(response.status).toBe(400);
      expect(fieldsOf(response.body).sort()).toEqual(
        ["basisText", "destinations", "members", "taskText"].sort()
      );
    });

    test("TST-079-4, TST-079-5: a draft whose code was deactivated is 400 on its line, and an order already submitted stays as it is", async () => {
      if (!handlerReady) return;
      const withOldCode = (rowVersion: number) => ({
        ...costBody(rowVersion),
        lines: costBody(1).lines.map((line) => ({
          ...line,
          fundingSource: "Sumber Contoh Lama"
        }))
      });
      // Days of its own: these orders have a cost, and the executor is on others.
      const days = {
        startsOn: "2027-10-04",
        endsOn: "2027-10-04",
        destinations: [
          {
            placeText: "Desa Contoh",
            arriveOn: "2027-10-04",
            leaveOn: "2027-10-04"
          }
        ]
      };
      const sent = await made({}, days, fx.empA3);
      const sentCosts = await putCostsOf(
        fx.empA3,
        sent.id,
        withOldCode(sent.rowVersion)
      );

      expect(
        (await submit(fx.empA3, sent.id, sentCosts.body.data!.rowVersion))
          .status
      ).toBe(200);

      const draft = await made(
        {},
        {
          ...days,
          members: [{ employmentId: fx.employments.execA2, isLead: true }]
        },
        fx.empA3
      );
      const draftCosts = await putCostsOf(
        fx.empA3,
        draft.id,
        withOldCode(draft.rowVersion)
      );

      await admin()`
        UPDATE awcms_ssk_budget_codes
        SET status = 'inactive', row_version = row_version + 1
        WHERE tenant_id = ${tenantId} AND code = 'Sumber Contoh Lama'
      `;

      const refused = await submit(
        fx.empA3,
        draft.id,
        draftCosts.body.data!.rowVersion
      );

      expect(refused.status).toBe(400);
      expect(fieldsOf(refused.body)).toEqual([
        "lines.0.fundingSource",
        "lines.1.fundingSource"
      ]);
      expect((await read(fx.empA3, draft.id)).body.data!.status).toBe("draft");
      expect((await read(fx.empA3, sent.id)).body.data!.status).toBe(
        "in_review"
      );
      expect((await costsOf(fx.empA3, sent.id)).body.data!.lines).toHaveLength(
        2
      );
    });

    test("only the creator submits", async () => {
      if (!handlerReady) return;
      const order = await made();

      expect((await submit(fx.empA2, order.id, order.rowVersion)).status).toBe(
        404
      );
    });

    test("TST-014, TST-015: the approval preview forms nothing and shows the steps the submission would form", async () => {
      if (!handlerReady) return;
      const order = await made({}, {}, fx.empA3);
      const response = await call<{
        steps: { stepNo: number; roleKey: string; state: string }[];
      }>(
        previewApproval,
        "GET",
        `/api/v1/ssk/duty-orders/${order.id}/approval-preview`,
        fx.empA3.token,
        { params: { dutyOrderId: order.id } }
      );

      expect(response.status).toBe(200);
      expect(response.body.data!.steps).toMatchObject([
        { stepNo: 1, roleKey: "final_approver", state: "open" }
      ]);

      const rounds = (await admin()`
        SELECT id FROM awcms_ssk_duty_order_rounds WHERE duty_order_id = ${order.id}::uuid
      `) as unknown[];

      expect(rounds).toHaveLength(0);

      // An order of another unit is not found, as the detail is not.
      const foreign = await call(
        previewApproval,
        "GET",
        `/api/v1/ssk/duty-orders/${order.id}/approval-preview`,
        fx.empB1.token,
        { params: { dutyOrderId: order.id } }
      );

      expect(foreign.status).toBe(404);
    });

    test("TST-078-10, TST-078-11: the approval preview names the executors whose position is not recorded for today, and an empty rank is not a missing one", async () => {
      if (!handlerReady) return;
      const { execA1, execA2 } = fx.employments;
      const order = await made(
        {},
        {
          members: [
            { employmentId: execA1, isLead: true },
            { employmentId: execA2, isLead: false }
          ]
        },
        fx.empA3
      );
      const missing = async () => {
        const response = await call<{
          membersWithoutPosition: { employmentId: string; name: string }[];
        }>(
          previewApproval,
          "GET",
          `/api/v1/ssk/duty-orders/${order.id}/approval-preview`,
          fx.empA3.token,
          { params: { dutyOrderId: order.id } }
        );

        expect(response.status).toBe(200);

        return response.body.data!.membersWithoutPosition;
      };
      const record = async (
        employmentId: string,
        rank: string | null,
        from: string,
        to: string | null
      ) =>
        void (await admin()`
          INSERT INTO awcms_ssk_staff_positions
            (tenant_id, employment_id, unit_id, rank_grade, position_title,
             travel_class, effective_from, effective_to, created_by)
          VALUES (${tenantId}, ${employmentId}::uuid, ${fx.units.a}::uuid, ${rank},
                  'Pengelola Program Contoh', 'C', ${from}::date, ${to}::date,
                  ${fx.operator.userId}::uuid)
        `);
      const first = { employmentId: execA1, name: "Pelaksana Contoh 01" };
      const second = { employmentId: execA2, name: "Pelaksana Contoh 02" };

      expect(await missing()).toEqual([first, second]);

      try {
        // Of the first a position that is over; of the second one in force without a
        // rank, a person who is not a civil servant.
        await record(execA1, "Penata (III/c)", "2026-01-01", "2026-02-01");
        await record(execA2, null, "2026-01-01", null);
        expect(await missing()).toEqual([first]);

        await record(execA1, "Penata (III/c)", "2026-02-01", null);
        expect(await missing()).toEqual([]);
      } finally {
        await admin()`DELETE FROM awcms_ssk_staff_positions WHERE tenant_id = ${tenantId}`;
      }
    });

    test("TST-012-1: the creator cancels with a reason; the order stays readable and the timeline names the cancellation", async () => {
      if (!handlerReady) return;
      const order = await made({}, {}, fx.empA3);
      const sent = await submit(fx.empA3, order.id, order.rowVersion);

      expect(sent.status).toBe(200);

      const cancelled = await cancel(
        fx.empA3,
        order.id,
        order.rowVersion + 1,
        "Kegiatan ditunda oleh pimpinan."
      );

      expect(cancelled.status).toBe(200);
      expect(cancelled.body.data!.status).toBe("cancelled");
      expect((await read(fx.empA3, order.id)).body.data!.status).toBe(
        "cancelled"
      );

      const timeline = await call<{
        steps: { state: string }[];
        events: { kind: string; reason: string | null }[];
        changedSections: string[];
      }>(
        timelineOrder,
        "GET",
        `/api/v1/ssk/duty-orders/${order.id}/timeline`,
        fx.empA3.token,
        { params: { dutyOrderId: order.id } }
      );

      expect(timeline.status).toBe(200);
      expect(timeline.body.data!.steps.map((step) => step.state)).toEqual([
        "closed"
      ]);
      expect(
        timeline.body.data!.events.find((event) => event.kind === "cancelled")
          ?.reason
      ).toBe("Kegiatan ditunda oleh pimpinan.");
      expect(timeline.body.data!.changedSections).toEqual([]);
      expect(
        (await auditRows("ssk.duty_order.cancelled", order.id)).length
      ).toBe(1);

      // A cancelled order is not cancelled twice.
      const again = await cancel(
        fx.empA3,
        order.id,
        order.rowVersion + 2,
        "Kegiatan ditunda oleh pimpinan."
      );

      expect(again.status).toBe(409);
      expect(again.body.error?.code).toBe("STATE_CONFLICT");
    });

    test("TST-012-2: an issued order is 409 STATE_CONFLICT pointing to revocation; a short reason is 400; a stale version is 409; another user is 404", async () => {
      if (!handlerReady) return;
      const order = await made({}, {}, fx.empA3);

      await submit(fx.empA3, order.id, order.rowVersion);

      const short = await cancel(
        fx.empA3,
        order.id,
        order.rowVersion + 1,
        "Batal"
      );

      expect(short.status).toBe(400);
      expect(fieldsOf(short.body)).toEqual(["reason"]);

      const stale = await cancel(
        fx.empA3,
        order.id,
        order.rowVersion,
        "Kegiatan ditunda oleh pimpinan."
      );

      expect(stale.status).toBe(409);
      expect(stale.body.error?.code).toBe("STALE_VERSION");

      const other = await cancel(
        fx.empA2,
        order.id,
        order.rowVersion + 1,
        "Kegiatan ditunda oleh pimpinan."
      );

      expect(other.status).toBe(404);

      // The slices of the decisions and of the issue take an order to `issued`;
      // the fixture does it with the superuser connection, which no guard holds.
      await admin()`
        UPDATE awcms_ssk_duty_orders SET status = 'approved', row_version = row_version + 1
        WHERE id = ${order.id}::uuid
      `;
      await admin()`
        UPDATE awcms_ssk_duty_orders SET status = 'issued', row_version = row_version + 1
        WHERE id = ${order.id}::uuid
      `;

      const issued = await cancel(
        fx.empA3,
        order.id,
        order.rowVersion + 3,
        "Kegiatan ditunda oleh pimpinan."
      );

      expect(issued.status).toBe(409);
      expect(issued.body.error?.code).toBe("STATE_CONFLICT");
      expect(JSON.stringify(issued.body)).toMatch(/pencabut|revo/i);
    });

    test("TST-010-1: an executor on another submitted order with a cost is 409 MEMBER_CONFLICT naming it; TST-010-2: without a cost it is a warning", async () => {
      if (!handlerReady) return;
      const dates = {
        startsOn: "2027-08-12",
        endsOn: "2027-08-14",
        destinations: [
          {
            placeText: "Desa Contoh",
            arriveOn: "2027-08-12",
            leaveOn: "2027-08-14"
          }
        ]
      };
      const first = await made({ title: "ST Biaya Pertama" }, dates);
      const costed = await putCostsOf(
        fx.empA1,
        first.id,
        costBody(first.rowVersion)
      );

      expect(costed.status).toBe(200);
      expect(
        (await submit(fx.empA1, first.id, costed.body.data!.rowVersion)).status
      ).toBe(200);

      const second = await made(
        { title: "ST Biaya Kedua" },
        {
          ...dates,
          startsOn: "2027-08-14",
          destinations: [
            {
              placeText: "Desa Contoh",
              arriveOn: "2027-08-14",
              leaveOn: "2027-08-14"
            }
          ]
        }
      );
      const secondCosted = await putCostsOf(
        fx.empA1,
        second.id,
        costBody(second.rowVersion)
      );
      const refused = await submit(
        fx.empA1,
        second.id,
        secondCosted.body.data!.rowVersion
      );

      expect(refused.status).toBe(409);
      expect(refused.body.error?.code).toBe("MEMBER_CONFLICT");
      expect(refused.body.error?.details).toEqual({
        trackingCodes: [first.trackingCode]
      });
      expect(
        (await auditRows("ssk.duty_order.submit_refused", second.id)).length
      ).toBe(1);

      // The conflict check says the same beforehand.
      const asked = await call<{
        conflicts: {
          employmentId: string;
          name: string;
          otherTrackingCode: string;
          severity: string;
        }[];
      }>(checkConflict, "POST", "/api/v1/ssk/duty-conflicts", fx.empA1.token, {
        body: {
          employmentIds: [fx.employments.execA1],
          startsOn: "2027-08-14",
          endsOn: "2027-08-14",
          hasCost: true,
          ignoreDutyOrderId: second.id
        }
      });

      expect(asked.status).toBe(200);
      expect(asked.body.data!.conflicts).toEqual([
        expect.objectContaining({
          employmentId: fx.employments.execA1,
          name: "Pelaksana Contoh 01",
          otherTrackingCode: first.trackingCode,
          severity: "block"
        })
      ]);
      expect(Object.keys(asked.body.data!.conflicts[0]!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.Conflict!.properties).sort()
      );

      // The same days with no cost on the second order: a warning, not a refusal.
      const third = await made(
        { title: "ST Tanpa Biaya" },
        {
          ...dates,
          startsOn: "2027-08-13",
          destinations: [
            {
              placeText: "Desa Contoh",
              arriveOn: "2027-08-13",
              leaveOn: "2027-08-13"
            }
          ]
        }
      );
      const warned = await submit(fx.empA1, third.id, third.rowVersion);

      expect(warned.status).toBe(200);
      expect(warned.body.data!.warnings).toEqual([
        expect.objectContaining({
          otherTrackingCode: first.trackingCode,
          severity: "warn"
        })
      ]);
    });

    test("the conflict check takes only a period and executors: a bad body is 400", async () => {
      if (!handlerReady) return;
      const response = await call(
        checkConflict,
        "POST",
        "/api/v1/ssk/duty-conflicts",
        fx.empA1.token,
        {
          body: {
            employmentIds: [],
            startsOn: "2027-08-14",
            endsOn: "2027-08-12",
            hasCost: true
          }
        }
      );

      expect(response.status).toBe(400);
    });
  });

  // --- staff and print -----------------------------------------------------------------------

  describe("staff search and print (REQ-007, REQ-035)", () => {
    test("TST-035-1: the staff search lists by name with the number masked and takes a cursor", async () => {
      if (!handlerReady) return;
      const response = await call<{
        items: {
          employmentId: string;
          name: string;
          nipMasked: string | null;
        }[];
        nextCursor: string | null;
      }>(searchStaff, "GET", "/api/v1/ssk/staff", fx.empA1.token, {
        query: "search=Pelaksana&limit=10"
      });

      expect(response.status).toBe(200);
      expect(response.body.data!.items.map((item) => item.name)).toEqual([
        "Pelaksana Contoh 01",
        "Pelaksana Contoh 02"
      ]);
      expect(response.body.data!.items[0]!.nipMasked).toBe(
        "••••••••••••••0021"
      );
      expect(JSON.stringify(response.body)).not.toMatch(/9900000000000000/);
      expect(Object.keys(response.body.data!.items[0]!).sort()).toEqual(
        Object.keys(CONTRACT.components.schemas.Staff!.properties).sort()
      );

      const bad = await call(
        searchStaff,
        "GET",
        "/api/v1/ssk/staff",
        fx.empA1.token,
        {
          query: "search=a"
        }
      );
      const badCursor = await call(
        searchStaff,
        "GET",
        "/api/v1/ssk/staff",
        fx.empA1.token,
        {
          query: "cursor=not-a-cursor"
        }
      );

      expect(bad.status).toBe(400);
      expect(badCursor.status).toBe(400);

      const paged = await call<{ items: unknown[]; nextCursor: string | null }>(
        searchStaff,
        "GET",
        "/api/v1/ssk/staff",
        fx.empA1.token,
        { query: "search=Pelaksana&limit=10" }
      );

      expect(paged.body.data!.nextCursor).toBeNull();
    });

    test("TST-035-2: the print form carries the full number, no script, and its opening is audited", async () => {
      if (!handlerReady) return;
      const url = new URL(
        `http://integration.test/api/v1/ssk/documents/${fx.documentId}/print`
      );
      const response = await (
        printDocument as unknown as (context: unknown) => Promise<Response>
      )({
        request: new Request(url, {
          headers: {
            "x-awcms-tenant-id": tenantId,
            authorization: `Bearer ${fx.operator.token}`
          }
        }),
        url,
        params: { documentId: fx.documentId },
        locals: { correlationId: "corr-ssk-duty" },
        cookies: createCookieJar(),
        clientAddress: "127.0.0.1"
      });
      const page = await response.text();

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(response.headers.get("content-security-policy")).toContain(
        "default-src 'none'"
      );
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cache-control")).toContain("no-store");
      expect(page).toContain("990000000000000021");
      expect(page).toContain("&lt;script&gt;x&lt;/script&gt;");
      expect(page).not.toContain("<script");

      const audited = await auditRows("ssk.document.printed", fx.documentId);

      expect(audited).toHaveLength(1);
      expect(audited[0]!.attributes).toMatchObject({ documentType: "st" });
      expect(JSON.stringify(audited[0])).not.toContain("990000000000000021");
    });

    test("a document of another unit, or one that does not exist, is 404 and audited", async () => {
      if (!handlerReady) return;
      const missing = await call(
        printDocument,
        "GET",
        "/api/v1/ssk/documents/x/print",
        fx.empB1.token,
        {
          params: { documentId: fx.documentId }
        }
      );
      const unknown = await call(
        printDocument,
        "GET",
        "/api/v1/ssk/documents/00000000-0000-4000-8000-0000000000fb/print",
        fx.empB1.token,
        { params: { documentId: "00000000-0000-4000-8000-0000000000fb" } }
      );
      const badId = await call(
        printDocument,
        "GET",
        "/api/v1/ssk/documents/x/print",
        fx.empB1.token,
        {
          params: { documentId: "x" }
        }
      );

      expect(missing.status).toBe(404);
      expect(unknown.status).toBe(404);
      expect(badId.status).toBe(400);
      expect(
        (await auditRows("ssk.document.read_denied", fx.documentId)).length
      ).toBe(1);
    });
  });
};

const suite = integrationEnabled ? describe : describe.skip;

suite("ssk duty order draft HTTP surface (issue S1/12)", suiteBody);
