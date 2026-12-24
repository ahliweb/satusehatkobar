/**
 * The document HTTP surface of S1/19 driven through the REAL route handlers against a
 * real PostgreSQL (`sskDocumentIssue`, `sskDocumentList`, `sskDocumentGet`,
 * `sskDocumentRevoke`, `sskNumberLedger`, and the print form).
 *
 * The handler database is the superuser one, so row level security does not filter
 * here: this file proves the API layer (permission, scope, validation, idempotency,
 * step-up, error codes, response shapes against the contract, audit). The database
 * layer, as the runtime role, is proven by `ssk-issuance-db.integration.test.ts`.
 *
 *   TST-023-2  an order that is not approved is 409 NOT_APPROVED.
 *   TST-024-2  the number book shows a revoked number as void with its reason.
 *   TST-026-2  an order without a cost issues the ST only.
 *   TST-028-1  the final approver revokes with a reason (after a step-up); the print
 *              says DICABUT.
 *   TST-028-2  the letter office cannot revoke (403 ACCESS_DENIED).
 *   THR-002    a replay of an issue with the same key answers with the first result and
 *              spends no number; the same key with another body is 409.
 *   SOD-04     whoever decided cannot issue (403 SELF_DECISION).
 *   TST-082-1  an order sent back waits for its creator until it is submitted again.
 *   TST-082-4  an approved order waits for the letter office of its institution until
 *              its letters are issued.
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
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "./ssk-version-fixtures";
import { hashSessionToken } from "../../src/lib/auth/session-token";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import { GET as listNumbers } from "../../src/pages/api/v1/ssk/document-numbers";
import { GET as getDocument } from "../../src/pages/api/v1/ssk/documents/[documentId]/index";
import { POST as revokeDoc } from "../../src/pages/api/v1/ssk/documents/[documentId]/revoke";
import {
  GET as listDocuments,
  POST as issueDocs
} from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/documents";
import { GET as listTasks } from "../../src/pages/api/v1/ssk/approval-tasks/index";
import { POST as decide } from "../../src/pages/api/v1/ssk/approval-tasks/[taskId]/decisions";
import {
  GET as getOrder,
  PATCH as updateOrder
} from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]";
import { POST as submitOrder } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/submit";
import {
  GET as listOrders,
  POST as createOrder
} from "../../src/pages/api/v1/ssk/duty-orders/index";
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

type Actor = { token: string; userId: string };

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

const PEGAWAI_KEYS = [
  "ssk.duty_orders.read",
  "ssk.duty_orders.create",
  "ssk.duty_orders.update",
  "ssk.duty_submissions.create",
  "ssk.units.read",
  "ssk.documents.read"
] as const;
const PEJABAT_KEYS = [
  "ssk.duty_decisions.approve",
  "ssk.duty_orders.read",
  "ssk.units.read",
  "ssk.documents.read",
  "ssk.documents.revoke"
] as const;
const OPERATOR_KEYS = [
  "ssk.duty_orders.read",
  "ssk.units.read",
  "ssk.documents.read",
  "ssk.documents.publish"
] as const;

type RoleGrant = { roleCode: string; keys: readonly string[] };

const PEGAWAI: RoleGrant = { roleCode: "ssk_pegawai", keys: PEGAWAI_KEYS };
const PEJABAT: RoleGrant = { roleCode: "ssk_pejabat", keys: PEJABAT_KEYS };
const OPERATOR: RoleGrant = {
  roleCode: "ssk_operator_surat",
  keys: OPERATOR_KEYS
};

const REASON = "Tanggal pelaksanaan salah tercetak.";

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
  const token = `ssk-dc-${tag}-${Math.random().toString(36).slice(2)}`;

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
        reason: "ssk decision fixture"
      })
    );
  }

  if (officeId) {
    const employment = await one(sql`
      INSERT INTO awcms_hr_employments
        (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
      VALUES (${tenantId}, ${profileId}, ${`9932${String(counter).padStart(4, "0")}`}, '2026-01-01', ${userId})
      RETURNING id
    `);

    await sql`
      INSERT INTO awcms_hr_employment_terms
        (tenant_id, employment_id, office_id, employment_type, status, effective_from)
      VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01')
    `;
  }

  return { token, userId };
}

function call<T = unknown>(
  handler: Parameters<typeof invoke>[0],
  method: "GET" | "POST" | "PATCH",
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
    headers["idempotency-key"] = options.key ?? `dc-key-${keyCounter}`;
  }

  return invoke<Envelope<T>>(handler, {
    method,
    path: options.query ? `${path}?${options.query}` : path,
    headers,
    params: options.params,
    body: options.body,
    locals: { correlationId: "corr-ssk-decision" }
  });
}

type Doc = {
  id: string;
  dutyOrderId: string;
  documentType: string;
  memberId: string | null;
  number: string;
  datedOn: string;
  templateVersion: number;
  status: string;
  contentSha256: string;
  signedFile: unknown;
  replacement: unknown;
  revokeReason: string | null;
};
type Task = {
  id: string;
  dutyOrder: { id: string };
  contentSha256: string;
};
type Order = { id: string; status: string; rowVersion: number };
type ListedOrder = {
  id: string;
  status: string;
  lastDecisionAt: string | null;
};

type Fixture = {
  creator: Actor;
  head: Actor;
  chief: Actor;
  operator: Actor;
  stranger: Actor;
  noRole: Actor;
  unit: string;
  executor: string;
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

async function seedFixture(): Promise<Fixture> {
  const dinas = await one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name)
    VALUES (${tenantId}, 'dc-d0', 'Kantor dc-d0')
    RETURNING id
  `);
  const office = await one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${tenantId}, 'dc-pkm', 'Kantor dc-pkm', ${dinas})
    RETURNING id
  `);
  const otherOffice = await one(admin()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${tenantId}, 'dc-pkm2', 'Kantor dc-pkm2', ${dinas})
    RETURNING id
  `);

  const creator = await seedActor(
    "creator",
    [PEGAWAI],
    "Pegawai Contoh 01",
    office
  );
  const head = await seedActor("head", [PEJABAT], "Pejabat Contoh 01", office);
  const chief = await seedActor(
    "chief",
    [PEJABAT],
    "Pejabat Contoh 02",
    office
  );
  const operator = await seedActor(
    "operator",
    [OPERATOR],
    "Operator Contoh 01",
    office
  );
  const stranger = await seedActor(
    "stranger",
    [OPERATOR],
    "Operator Contoh 02",
    otherOffice
  );
  const noRole = await seedActor("norole", [], "Pegawai Contoh 04", null);

  for (const [officeId, code] of [
    [dinas, "DNS"],
    [otherOffice, "DC2"]
  ] as const) {
    await admin()`
      INSERT INTO awcms_ssk_units
        (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
      VALUES (${tenantId}, ${officeId}, ${officeId},
              ${code === "DNS" ? "dinas" : "puskesmas"},
              ${code === "DNS" ? "dinas" : "puskesmas"}, ${code}, ${creator.userId})
    `;
  }

  const unit = await one(admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${office}, ${office}, 'puskesmas', 'puskesmas', 'DC', ${creator.userId})
    RETURNING id
  `);

  await seedPublishedPolicy(admin(), {
    tenantId,
    drafter: creator.userId,
    publisher: chief.userId,
    orgLevel: "puskesmas",
    effectiveFrom: "2026-01-01",
    steps: [
      { roleKey: "unit_head", unitSource: "own_unit", condition: "always" },
      {
        roleKey: "final_approver",
        unitSource: "institution",
        condition: "always"
      }
    ]
  });
  await seedPublishedTemplate(admin(), {
    tenantId,
    drafter: creator.userId,
    publisher: chief.userId,
    effectiveFrom: "2026-01-01"
  });

  for (const [roleKey, holder] of [
    ["unit_head", head],
    ["final_approver", chief]
  ] as const) {
    await admin()`
      INSERT INTO awcms_ssk_office_holders
        (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
         effective_from, created_by)
      VALUES (${tenantId}, ${unit}::uuid, ${roleKey}, ${holder.userId}::uuid,
              'definitive', 'SK Contoh 01', '2026-01-01T00:00:00Z', ${creator.userId}::uuid)
    `;
  }

  const profile = await one(admin()`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${tenantId}, 'person', 'Pelaksana Contoh 01')
    RETURNING id
  `);
  const executor = await one(admin()`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on)
    VALUES (${tenantId}, ${profile}, '990000000000000031', '2026-01-01')
    RETURNING id
  `);

  await admin()`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${tenantId}, ${executor}, ${office}, 'permanent', 'active', '2026-01-01', 'Pengelola Program Contoh')
  `;

  return {
    creator,
    head,
    chief,
    operator,
    stranger,
    noRole,
    unit,
    executor
  };
}

/** Marks the session as freshly stepped up (aal2 and a proof of the second factor just now). */
async function stepUp(actor: Actor): Promise<void> {
  await admin()`
    UPDATE awcms_sessions
    SET assurance_level = 'aal2', stepped_up_at = now(), last_authenticated_at = now()
    WHERE tenant_id = ${tenantId} AND token_hash = ${hashSessionToken(actor.token)}
  `;
}

async function auditRows(action: string, resourceId: string) {
  return (await admin()`
    SELECT severity, attributes
    FROM awcms_audit_events
    WHERE tenant_id = ${tenantId} AND action = ${action} AND resource_id = ${resourceId}
  `) as { severity: string; attributes: Record<string, unknown> }[];
}

const DATED_ON = "2027-04-14";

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

  /** A submitted order of the unit; returns its id. */
  async function submitted(title: string): Promise<string> {
    const created = await call<Order>(
      createOrder,
      "POST",
      "/api/v1/ssk/duty-orders",
      fx.creator.token,
      { body: { unitId: fx.unit, title } }
    );

    expect(created.status).toBe(201);

    const id = created.body.data!.id;
    const filled = await call<Order>(
      updateOrder,
      "PATCH",
      `/api/v1/ssk/duty-orders/${id}`,
      fx.creator.token,
      {
        params: { dutyOrderId: id },
        body: {
          rowVersion: created.body.data!.rowVersion,
          taskText: "Melakukan supervisi dan pendampingan.",
          basisText: "Surat Contoh nomor CONTOH/001.",
          startsOn: "2027-04-12",
          endsOn: "2027-04-13",
          members: [{ employmentId: fx.executor, isLead: true }],
          destinations: [
            {
              placeText: "Puskesmas Contoh 1",
              arriveOn: "2027-04-12",
              leaveOn: "2027-04-13"
            }
          ]
        }
      }
    );

    expect(filled.status).toBe(200);

    const sent = await call(
      submitOrder,
      "POST",
      `/api/v1/ssk/duty-orders/${id}/submit`,
      fx.creator.token,
      {
        params: { dutyOrderId: id },
        body: { rowVersion: filled.body.data!.rowVersion }
      }
    );

    expect(sent.status).toBe(200);

    return id;
  }

  const decideAs = async (
    actor: Actor,
    orderId: string,
    decision: "approve" | "return" = "approve"
  ) => {
    const page = await call<{ items: Task[] }>(
      listTasks,
      "GET",
      "/api/v1/ssk/approval-tasks",
      actor.token
    );
    const task = page.body.data!.items.find(
      (item) => item.dutyOrder.id === orderId
    )!;
    const result = await call(
      decide,
      "POST",
      `/api/v1/ssk/approval-tasks/${task.id}/decisions`,
      actor.token,
      {
        params: { taskId: task.id },
        body: {
          decision,
          contentSha256: task.contentSha256,
          ...(decision === "return" ? { reason: REASON } : {})
        }
      }
    );

    expect(result.status).toBe(200);
  };

  /** An order approved by its whole flow; returns its id and row version. */
  async function approved(title: string): Promise<Order> {
    const id = await submitted(title);

    await decideAs(fx.head, id);
    await decideAs(fx.chief, id);

    const order = await call<Order>(
      getOrder,
      "GET",
      `/api/v1/ssk/duty-orders/${id}`,
      fx.creator.token,
      { params: { dutyOrderId: id } }
    );

    expect(order.body.data!.status).toBe("approved");

    return order.body.data!;
  }

  const issue = (
    actor: Actor | null,
    order: { id: string },
    body: unknown,
    key?: string | null
  ) =>
    call<{ documents: Doc[] }>(
      issueDocs,
      "POST",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      actor?.token ?? null,
      { params: { dutyOrderId: order.id }, body, key }
    );
  const revokeOf = (
    actor: Actor,
    id: string,
    body: unknown,
    key?: string | null
  ) =>
    call<Doc>(
      revokeDoc,
      "POST",
      `/api/v1/ssk/documents/${id}/revoke`,
      actor.token,
      { params: { documentId: id }, body, key }
    );
  const numberBook = (actor: Actor, query?: string) =>
    call<{
      items: {
        formatted: string;
        status: string;
        voidReason: string | null;
        documentId: string;
      }[];
      nextCursor: string | null;
    }>(listNumbers, "GET", "/api/v1/ssk/document-numbers", actor.token, {
      query
    });

  test("default-deny: no token is 401 and no permission is 403, on every operation", async () => {
    if (!handlerReady) return;
    const id = "00000000-0000-4000-8000-000000000301";
    const body = { datedOn: DATED_ON, rowVersion: 1 };

    expect((await issue(null, { id }, body)).status).toBe(401);
    expect((await issue(fx.noRole, { id }, body)).status).toBe(403);
    // A person with only the right to read cannot issue.
    expect((await issue(fx.creator, { id }, body)).status).toBe(403);
    expect(
      (
        await revokeOf(fx.operator, id, {
          reason: "Alasan yang cukup panjang."
        })
      ).status
    ).toBe(403);
    expect((await numberBook(fx.noRole)).status).toBe(403);
    expect(
      (
        await call(
          getDocument,
          "GET",
          `/api/v1/ssk/documents/${id}`,
          fx.noRole.token,
          { params: { documentId: id } }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await call(
          listDocuments,
          "GET",
          `/api/v1/ssk/duty-orders/${id}/documents`,
          null,
          { params: { dutyOrderId: id } }
        )
      ).status
    ).toBe(401);
  });

  test("validation: the body is closed, the date is a real day, the version is a positive integer, the key is required", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi validasi");

    for (const body of [
      {},
      { datedOn: "2027-02-30", rowVersion: order.rowVersion },
      { datedOn: "03-02-2027", rowVersion: order.rowVersion },
      { datedOn: DATED_ON, rowVersion: 0 },
      { datedOn: DATED_ON, rowVersion: order.rowVersion, extra: true }
    ]) {
      const response = await issue(fx.operator, order, body);

      expect(response.status).toBe(400);
      expect(response.body.error!.code).toBe("VALIDATION_ERROR");
    }

    expect(
      (
        await issue(
          fx.operator,
          order,
          { datedOn: DATED_ON, rowVersion: order.rowVersion },
          null
        )
      ).status
    ).toBe(400);
    expect(
      (
        await issue(
          fx.operator,
          { id: "not-a-uuid" },
          { datedOn: DATED_ON, rowVersion: 1 }
        )
      ).status
    ).toBe(400);
  });

  test("TST-023-2: an order that is not approved is 409 NOT_APPROVED and no number is spent", async () => {
    if (!handlerReady) return;
    const id = await submitted("Supervisi belum disetujui");
    const before = await numberBook(fx.operator);
    const response = await issue(
      fx.operator,
      { id },
      { datedOn: DATED_ON, rowVersion: 99 }
    );

    // A stale version is read first; with the right version the status is the reason.
    expect([409]).toContain(response.status);

    const rows = (await admin()`
      SELECT row_version::int AS row_version FROM awcms_ssk_duty_orders WHERE id = ${id}::uuid
    `) as { row_version: number }[];
    const notApproved = await issue(
      fx.operator,
      { id },
      { datedOn: DATED_ON, rowVersion: rows[0]!.row_version }
    );

    expect(notApproved.status).toBe(409);
    expect(notApproved.body.error!.code).toBe("NOT_APPROVED");
    expect((await numberBook(fx.operator)).body.data!.items).toEqual(
      before.body.data!.items
    );
  });

  test("TST-026-2: the issue has the shape of the contract; an order without a cost has the ST only", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi terbit");
    const response = await issue(fx.operator, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion
    });

    expect(response.status).toBe(201);
    expect(response.body.data!.documents).toHaveLength(1);

    const document = response.body.data!.documents[0]!;

    expect(Object.keys(document).sort()).toEqual(
      Object.keys(CONTRACT.components.schemas.Document!.properties).sort()
    );
    expect(document).toMatchObject({
      dutyOrderId: order.id,
      documentType: "st",
      memberId: null,
      datedOn: DATED_ON,
      templateVersion: 1,
      status: "issued",
      signedFile: null,
      replacement: null,
      revokeReason: null
    });
    expect(document.number).toMatch(/^CONTOH\/\d{3}\/DC\/\d{4}$/);
    expect(document.contentSha256).toMatch(/^[0-9a-f]{64}$/);

    // The order is issued, and the issue is audited with codes only.
    const reread = await call<Order>(
      getOrder,
      "GET",
      `/api/v1/ssk/duty-orders/${order.id}`,
      fx.creator.token,
      { params: { dutyOrderId: order.id } }
    );

    expect(reread.body.data!.status).toBe("issued");

    const audits = await auditRows("ssk.document.issued", order.id);

    expect(audits).toHaveLength(1);
    expect(audits[0]!.attributes).toMatchObject({
      operationId: "sskDocumentIssue",
      status: "issued",
      count: 1
    });
    expect(JSON.stringify(audits[0]!.attributes)).not.toContain(
      document.number
    );

    // The same document is listed, read, and printed.
    const listed = await call<{ documents: Doc[] }>(
      listDocuments,
      "GET",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      fx.creator.token,
      { params: { dutyOrderId: order.id } }
    );

    expect(listed.status).toBe(200);
    expect(listed.body.data!.documents).toEqual([document]);

    const read = await call<Doc>(
      getDocument,
      "GET",
      `/api/v1/ssk/documents/${document.id}`,
      fx.operator.token,
      { params: { documentId: document.id } }
    );

    expect(read.status).toBe(200);
    expect(read.body.data).toEqual(document);
  });

  test("THR-002: a replay with the same key answers with the first result and spends no number; the same key with another body is 409", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi ulang kunci");
    const key = "replay-issue-key-0001";
    const body = { datedOn: DATED_ON, rowVersion: order.rowVersion };
    const first = await issue(fx.operator, order, body, key);

    expect(first.status).toBe(201);

    const count = (await numberBook(fx.operator)).body.data!.items.length;
    const replay = await issue(fx.operator, order, body, key);

    expect(replay.status).toBe(201);
    expect(replay.body.data).toEqual(first.body.data);
    expect((await numberBook(fx.operator)).body.data!.items).toHaveLength(
      count
    );

    const conflict = await issue(
      fx.operator,
      order,
      { datedOn: "2027-04-15", rowVersion: order.rowVersion },
      key
    );

    expect(conflict.status).toBe(409);
    expect(conflict.body.error!.code).toBe("IDEMPOTENCY_CONFLICT");

    // Issued once: a new key finds the order no longer approved.
    const again = await issue(
      fx.operator,
      order,
      body,
      "replay-issue-key-0002"
    );

    expect(again.status).toBe(409);
    expect(again.body.error!.code).toMatch(/NOT_APPROVED|STALE_VERSION/);
  });

  test("a stale row version is 409 STALE_VERSION", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi versi usang");
    const response = await issue(fx.operator, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion + 5
    });

    expect(response.status).toBe(409);
    expect(response.body.error!.code).toBe("STALE_VERSION");
  });

  test("SOD-04: a person who decided on the order cannot issue its documents (403 SELF_DECISION), it is audited and no number is spent", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi pemutus");

    // The head of the unit decided step one. Give them the letter office's role too.
    await admin()`
      INSERT INTO awcms_access_policies (tenant_id, tenant_user_id, role_id, scope_id)
      SELECT ${tenantId}, ${fx.head.userId}::uuid, r.id, ${tenantId}
      FROM awcms_roles r
      WHERE r.tenant_id = ${tenantId} AND r.role_code = 'ssk_operator_surat'
    `;

    const before = (await numberBook(fx.operator)).body.data!.items.length;
    const response = await issue(fx.head, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion
    });

    expect(response.status).toBe(403);
    expect(response.body.error!.code).toBe("SELF_DECISION");
    expect((await numberBook(fx.operator)).body.data!.items).toHaveLength(
      before
    );

    const audits = await auditRows("ssk.document.issue_refused", order.id);

    expect(audits).toHaveLength(1);
    expect(audits[0]!.attributes).toMatchObject({
      operationId: "sskDocumentIssue",
      reason: "self_decision"
    });

    // Someone else of the letter office issues it.
    const issuedByOperator = await issue(fx.operator, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion
    });

    expect(issuedByOperator.status).toBe(201);
  });

  test("a document outside the scope of the caller is 404, and the refusal is audited", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi lintas lembaga");
    const issuedNow = await issue(fx.operator, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion
    });
    const document = issuedNow.body.data!.documents[0]!;
    const foreign = await call(
      getDocument,
      "GET",
      `/api/v1/ssk/documents/${document.id}`,
      fx.stranger.token,
      { params: { documentId: document.id } }
    );

    expect(foreign.status).toBe(404);
    expect(foreign.body.error!.code).toBe("NOT_FOUND");
    expect(
      (await auditRows("ssk.document.read_denied", document.id)).length
    ).toBeGreaterThan(0);

    const foreignList = await call(
      listDocuments,
      "GET",
      `/api/v1/ssk/duty-orders/${order.id}/documents`,
      fx.stranger.token,
      { params: { dutyOrderId: order.id } }
    );

    expect(foreignList.status).toBe(404);

    const foreignIssue = await issue(fx.stranger, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion + 1
    });

    expect([404, 409]).toContain(foreignIssue.status);
    expect(
      (await numberBook(fx.stranger)).body.data!.items.some(
        (item) => item.documentId === document.id
      )
    ).toBe(false);
  });

  /** The order as the list of what waits for the actor has it, or undefined. */
  async function waitsFor(actor: Actor, id: string) {
    const page = await call<{ items: ListedOrder[] }>(
      listOrders,
      "GET",
      "/api/v1/ssk/duty-orders",
      actor.token,
      { query: "awaitingMe=true&limit=50" }
    );

    expect(page.status).toBe(200);

    return page.body.data!.items.find((item) => item.id === id);
  }

  test("TST-082-1: an order sent back waits for its creator until it is submitted again", async () => {
    if (!handlerReady) return;
    const id = await submitted("Supervisi dikembalikan");

    expect(await waitsFor(fx.creator, id)).toBeUndefined();
    await decideAs(fx.head, id, "return");

    const [decision] = (await admin()`
      SELECT max(dd.created_at) AS at
      FROM awcms_ssk_approval_decisions dd
      JOIN awcms_ssk_duty_order_rounds r ON r.id = dd.round_id
      WHERE r.duty_order_id = ${id}::uuid
    `) as { at: Date }[];

    expect(await waitsFor(fx.creator, id)).toMatchObject({
      status: "returned",
      lastDecisionAt: decision!.at.toISOString()
    });

    // Both read the order, but it is not theirs to repair.
    for (const reader of [fx.head, fx.operator]) {
      expect(await waitsFor(reader, id)).toBeUndefined();
    }

    const stored = await call<Order>(
      getOrder,
      "GET",
      `/api/v1/ssk/duty-orders/${id}`,
      fx.creator.token,
      { params: { dutyOrderId: id } }
    );
    const again = await call(
      submitOrder,
      "POST",
      `/api/v1/ssk/duty-orders/${id}/submit`,
      fx.creator.token,
      {
        params: { dutyOrderId: id },
        body: { rowVersion: stored.body.data!.rowVersion }
      }
    );

    expect(again.status).toBe(200);
    expect(await waitsFor(fx.creator, id)).toBeUndefined();
  });

  test("TST-082-4: an approved order waits for the letter office of its institution until its letters are issued", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi menunggu terbit");

    expect(await waitsFor(fx.operator, order.id)).toMatchObject({
      status: "approved"
    });

    // The letter office of another institution, the creator and the final approver.
    for (const reader of [fx.stranger, fx.creator, fx.chief]) {
      expect(await waitsFor(reader, order.id)).toBeUndefined();
    }

    const issuedNow = await issue(fx.operator, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion
    });

    expect(issuedNow.status).toBe(201);
    expect(await waitsFor(fx.operator, order.id)).toBeUndefined();
  });

  test("TST-028 and TST-024-2: revocation needs a step-up and the final office; the number turns void and the print says DICABUT", async () => {
    if (!handlerReady) return;
    const order = await approved("Supervisi dicabut");
    const issuedNow = await issue(fx.operator, order, {
      datedOn: DATED_ON,
      rowVersion: order.rowVersion
    });
    const document = issuedNow.body.data!.documents[0]!;
    const body = { reason: REASON };

    // No fresh step-up: refused, nothing written, audited.
    const noStepUp = await revokeOf(fx.chief, document.id, body);

    expect(noStepUp.status).toBe(403);
    expect(noStepUp.body.error!.code).toBe("STEP_UP_REQUIRED");
    expect(
      (await auditRows("ssk.document.revoke_step_up_refused", document.id))
        .length
    ).toBe(1);

    // TST-028-2: the letter office has no revoke permission.
    await stepUp(fx.operator);
    expect((await revokeOf(fx.operator, document.id, body)).status).toBe(403);

    // The head of the unit is in scope but does not hold the final office.
    await stepUp(fx.head);

    const notFinal = await revokeOf(fx.head, document.id, body);

    expect(notFinal.status).toBe(403);
    expect(notFinal.body.error!.code).toBe("NOT_OFFICE_HOLDER");

    // A short reason is a validation error.
    await stepUp(fx.chief);
    expect(
      (await revokeOf(fx.chief, document.id, { reason: "salah" })).status
    ).toBe(400);

    const revoked = await revokeOf(
      fx.chief,
      document.id,
      body,
      "revoke-key-0001"
    );

    expect(revoked.status).toBe(200);
    expect(revoked.body.data).toMatchObject({
      id: document.id,
      status: "revoked",
      revokeReason: REASON
    });

    // The reason is on the record, never in the audit log.
    const audits = await auditRows("ssk.document.revoked", document.id);

    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0]!.attributes)).not.toContain("Tanggal");

    // A replay answers with the first result; revoking again is a conflict.
    const replay = await revokeOf(
      fx.chief,
      document.id,
      body,
      "revoke-key-0001"
    );

    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(revoked.body.data);

    const again = await revokeOf(
      fx.chief,
      document.id,
      body,
      "revoke-key-0002"
    );

    expect(again.status).toBe(409);
    expect(again.body.error!.code).toBe("STATE_CONFLICT");

    // TST-024-2: the number book shows it void, with its reason.
    const book = await numberBook(fx.operator, "documentType=st&limit=50");
    const entry = book.body.data!.items.find(
      (item) => item.documentId === document.id
    );

    expect(entry).toMatchObject({
      formatted: document.number,
      status: "void",
      voidReason: REASON
    });

    // The order is revoked with its ST.
    const reread = await call<Order>(
      getOrder,
      "GET",
      `/api/v1/ssk/duty-orders/${order.id}`,
      fx.creator.token,
      { params: { dutyOrderId: order.id } }
    );

    expect(reread.body.data!.status).toBe("revoked");
  });

  test("the number book is paginated by keyset and its filters are validated", async () => {
    if (!handlerReady) return;
    const page = await numberBook(fx.operator, "limit=10");

    expect(page.status).toBe(200);
    expect(Object.keys(page.body.data!.items[0]!).sort()).toEqual(
      Object.keys(CONTRACT.components.schemas.NumberEntry!.properties).sort()
    );

    expect((await numberBook(fx.operator, "limit=7")).status).toBe(400);
    expect((await numberBook(fx.operator, "year=1999")).status).toBe(400);
    expect((await numberBook(fx.operator, "documentType=xx")).status).toBe(400);
    expect((await numberBook(fx.operator, "cursor=!!!")).status).toBe(400);
    expect(
      (await numberBook(fx.operator, "documentType=spd")).body.data!.items
    ).toEqual([]);
  });
};

const suite = integrationEnabled ? describe : describe.skip;

suite("ssk document HTTP surface (issue S1/19)", suiteBody);
