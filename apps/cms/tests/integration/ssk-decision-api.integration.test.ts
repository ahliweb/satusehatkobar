/**
 * The decision HTTP surface of S1/16 driven through the REAL route handlers against a
 * real PostgreSQL (`sskApprovalTaskList`, `sskApprovalDecide`).
 *
 * The handler database is the superuser one, so row level security does not filter
 * here: this file proves the API layer (permission, scope, validation, idempotency,
 * error codes, response shapes against the contract, audit, the lock that settles two
 * simultaneous decisions). The database layer, as the runtime role, is proven by
 * `ssk-decision-db.integration.test.ts`.
 *
 *   TST-016-1/2, TST-017, TST-018 ... the same ids, seen from the API: a decision
 *              needs the permission of its kind; a stranger finds nothing (404).
 *   TST-019-1  a return without a reason is 400 on the reason field.
 *   TST-019-2  a rejection with a reason ends the order as rejected.
 *   TST-021-1  the queue lists the open step of the official, with the contract's shape.
 *   TST-021-2  an official with nothing to decide gets an empty page.
 *   THR-005    two simultaneous decisions on one step: one 200, one 409.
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
import { seedPublishedPolicy } from "./ssk-version-fixtures";
import { hashSessionToken } from "../../src/lib/auth/session-token";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { grantRolePolicy } from "../../src/modules/identity-access/application/access-policy-writer";
import { GET as listTasks } from "../../src/pages/api/v1/ssk/approval-tasks/index";
import { POST as decide } from "../../src/pages/api/v1/ssk/approval-tasks/[taskId]/decisions";
import {
  GET as getOrder,
  PATCH as updateOrder
} from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]";
import { POST as submitOrder } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/submit";
import { POST as createOrder } from "../../src/pages/api/v1/ssk/duty-orders/index";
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
  "ssk.units.read"
] as const;
const PEJABAT_KEYS = [
  "ssk.duty_decisions.approve",
  "ssk.duty_orders.read",
  "ssk.units.read"
] as const;

type RoleGrant = { roleCode: string; keys: readonly string[] };

const PEGAWAI: RoleGrant = { roleCode: "ssk_pegawai", keys: PEGAWAI_KEYS };
const PEJABAT: RoleGrant = { roleCode: "ssk_pejabat", keys: PEJABAT_KEYS };
// A second role that only adds the permission to reject (it is not an SSK role).
const REJECTOR: RoleGrant = {
  roleCode: "decision_rejector",
  keys: ["ssk.duty_decisions.reject"]
};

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

type Task = {
  id: string;
  dutyOrder: { id: string; trackingCode: string; status: string };
  stepNo: number;
  roleLabel: string;
  openedAt: string;
  isLate: boolean;
  contentSha256: string;
  hasOverlapWarning: boolean;
};
type Page = { items: Task[]; nextCursor: string | null };
type Result = { dutyOrderStatus: string; nextRoleLabel: string | null };
type Order = { id: string; status: string; rowVersion: number };

type Fixture = {
  creator: Actor;
  head: Actor;
  chief: Actor;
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

  const creator = await seedActor(
    "creator",
    [PEGAWAI],
    "Pegawai Contoh 01",
    office
  );
  const head = await seedActor("head", [PEJABAT], "Pejabat Contoh 01", office);
  const chief = await seedActor(
    "chief",
    [PEJABAT, REJECTOR],
    "Pejabat Contoh 02",
    office
  );
  const stranger = await seedActor(
    "stranger",
    [PEJABAT],
    "Pejabat Contoh 03",
    office
  );
  const noRole = await seedActor("norole", [], "Pegawai Contoh 04", null);
  await admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${dinas}, ${dinas}, 'dinas', 'dinas', 'DNS', ${creator.userId})
  `;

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

  return { creator, head, chief, stranger, noRole, unit, executor };
}

async function auditRows(action: string, resourceId: string) {
  return (await admin()`
    SELECT severity, attributes
    FROM awcms_audit_events
    WHERE tenant_id = ${tenantId} AND action = ${action} AND resource_id = ${resourceId}
  `) as { severity: string; attributes: Record<string, unknown> }[];
}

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

  const queue = (actor: Actor, query?: string) =>
    call<Page>(listTasks, "GET", "/api/v1/ssk/approval-tasks", actor.token, {
      query
    });
  const decideOn = (
    actor: Actor,
    taskId: string,
    body: unknown,
    key?: string | null
  ) =>
    call<Result>(
      decide,
      "POST",
      `/api/v1/ssk/approval-tasks/${taskId}/decisions`,
      actor.token,
      { params: { taskId }, body, key }
    );
  const taskOf = async (actor: Actor, orderId: string): Promise<Task> => {
    const page = await queue(actor);

    return page.body.data!.items.find((item) => item.dutyOrder.id === orderId)!;
  };
  const statusOf = async (id: string) =>
    (
      await call<Order>(
        getOrder,
        "GET",
        `/api/v1/ssk/duty-orders/${id}`,
        fx.creator.token,
        { params: { dutyOrderId: id } }
      )
    ).body.data!.status;

  test("default-deny: no token is 401 and no permission is 403, on both operations", async () => {
    if (!handlerReady) return;
    const id = "00000000-0000-4000-8000-000000000301";

    expect((await queue(fx.noRole)).status).toBe(403);
    expect((await queue(fx.creator)).status).toBe(403);
    expect(
      (await call(listTasks, "GET", "/api/v1/ssk/approval-tasks", null)).status
    ).toBe(401);
    expect(
      (
        await decideOn(fx.noRole, id, {
          decision: "approve",
          contentSha256: "a".repeat(64)
        })
      ).status
    ).toBe(403);
    expect(
      (
        await call(
          decide,
          "POST",
          `/api/v1/ssk/approval-tasks/${id}/decisions`,
          null,
          { params: { taskId: id }, body: {} }
        )
      ).status
    ).toBe(401);
  });

  test("TST-021-2: the official with nothing to decide gets an empty page", async () => {
    if (!handlerReady) return;
    const response = await queue(fx.head);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ items: [], nextCursor: null });
  });

  test("the queue and the answer have the shape of the contract; the full path approves the order", async () => {
    if (!handlerReady) return;
    const id = await submitted("Supervisi lengkap");
    const page = await queue(fx.head);

    expect(page.status).toBe(200);
    expect(page.body.data!.items).toHaveLength(1);

    const task = page.body.data!.items[0]!;

    expect(Object.keys(task).sort()).toEqual(
      Object.keys(CONTRACT.components.schemas.ApprovalTask!.properties).sort()
    );
    expect(task).toMatchObject({
      stepNo: 1,
      isLate: false,
      hasOverlapWarning: false
    });
    expect(task.dutyOrder.id).toBe(id);
    expect(task.contentSha256).toMatch(/^[0-9a-f]{64}$/);

    // The chief has no task yet: the final step only waits.
    expect((await queue(fx.chief)).body.data!.items).toEqual([]);

    const first = await decideOn(fx.head, task.id, {
      decision: "approve",
      contentSha256: task.contentSha256
    });

    expect(first.status).toBe(200);
    expect(Object.keys(first.body.data!).sort()).toEqual(
      Object.keys(CONTRACT.components.schemas.DecisionResult!.properties).sort()
    );
    expect(first.body.data).toEqual({
      dutyOrderStatus: "in_review",
      nextRoleLabel: "Penyetuju akhir"
    });
    expect((await queue(fx.head)).body.data!.items).toEqual([]);

    const last = await taskOf(fx.chief, id);
    const second = await decideOn(fx.chief, last.id, {
      decision: "approve",
      contentSha256: last.contentSha256
    });

    expect(second.body.data).toEqual({
      dutyOrderStatus: "approved",
      nextRoleLabel: null
    });
    expect(await statusOf(id)).toBe("approved");

    // The decision is audited, with codes only.
    const audits = await auditRows("ssk.approval.decided", last.id);

    expect(audits).toHaveLength(1);
    expect(audits[0]!.attributes).toMatchObject({
      operationId: "sskApprovalDecide",
      decision: "approve",
      roleKey: "final_approver",
      capacity: "definitive",
      status: "approved"
    });
  });

  test("TST-019-1: a return without a reason is 400 on the reason field, and the step stays open", async () => {
    if (!handlerReady) return;
    const id = await submitted("Supervisi dikembalikan");
    const task = await taskOf(fx.head, id);

    for (const reason of [undefined, "pendek"]) {
      const response = await decideOn(fx.head, task.id, {
        decision: "return",
        reason,
        contentSha256: task.contentSha256
      });

      expect(response.status).toBe(400);
      expect(response.body.error!.code).toBe("VALIDATION_ERROR");
      expect(
        (
          (response.body.error!.details?.fields ?? []) as { field: string }[]
        ).map((entry) => entry.field)
      ).toEqual(["reason"]);
    }

    expect(await statusOf(id)).toBe("in_review");

    const returned = await decideOn(fx.head, task.id, {
      decision: "return",
      reason: "Lengkapi dasar penugasan sebelum diajukan lagi.",
      contentSha256: task.contentSha256
    });

    expect(returned.body.data).toEqual({
      dutyOrderStatus: "returned",
      nextRoleLabel: null
    });
    expect(await statusOf(id)).toBe("returned");
  });

  test("TST-019-2: a rejection needs its own permission, and with it ends the order as rejected", async () => {
    if (!handlerReady) return;
    const id = await submitted("Supervisi ditolak");
    const first = await taskOf(fx.head, id);

    // The head holds `approve` but not `reject`.
    const denied = await decideOn(fx.head, first.id, {
      decision: "reject",
      reason: "Kegiatan tidak sesuai dengan prioritas tahun ini.",
      contentSha256: first.contentSha256
    });

    expect(denied.status).toBe(403);
    expect(denied.body.error!.code).toBe("ACCESS_DENIED");
    expect(await statusOf(id)).toBe("in_review");

    await decideOn(fx.head, first.id, {
      decision: "approve",
      contentSha256: first.contentSha256
    });

    const last = await taskOf(fx.chief, id);
    const rejected = await decideOn(fx.chief, last.id, {
      decision: "reject",
      reason: "Kegiatan tidak sesuai dengan prioritas tahun ini.",
      contentSha256: last.contentSha256
    });

    expect(rejected.body.data).toEqual({
      dutyOrderStatus: "rejected",
      nextRoleLabel: null
    });
    expect(await statusOf(id)).toBe("rejected");
  });

  test("errors: a stranger finds nothing (404), a stale content is 409, a step decided twice is 409, a replay answers the first result", async () => {
    if (!handlerReady) return;
    const id = await submitted("Supervisi galat");
    const task = await taskOf(fx.head, id);
    const body = { decision: "approve", contentSha256: task.contentSha256 };

    // A pejabat who holds no office of this step: not found, audited.
    const foreign = await decideOn(fx.stranger, task.id, body);

    expect(foreign.status).toBe(404);
    expect(foreign.body.error!.code).toBe("NOT_FOUND");
    expect(
      (await auditRows("ssk.approval.decision_refused", task.id))[0]
    ).toMatchObject({
      severity: "warning",
      attributes: { decision: "approve", reason: "not_in_scope" }
    });
    expect(
      (await decideOn(fx.head, "00000000-0000-4000-8000-000000000302", body))
        .status
    ).toBe(404);
    expect((await decideOn(fx.head, "not-a-uuid", body)).status).toBe(400);

    // The content the official saw is not the content of the round.
    const stale = await decideOn(fx.head, task.id, {
      decision: "approve",
      contentSha256: "f".repeat(64)
    });

    expect(stale.status).toBe(409);
    expect(stale.body.error!.code).toBe("STALE_ROUND");

    // The decision, and the same request again with the same key.
    const key = "dc-replay-key-1";
    const decided = await decideOn(fx.head, task.id, body, key);
    const replay = await decideOn(fx.head, task.id, body, key);

    expect(decided.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(decided.body.data);
    expect(await auditRows("ssk.approval.decided", task.id)).toHaveLength(1);

    // The same key with another body is a conflict.
    const conflict = await decideOn(
      fx.head,
      task.id,
      { ...body, reason: "Catatan persetujuan contoh." },
      key
    );

    expect(conflict.status).toBe(409);
    expect(conflict.body.error!.code).toBe("IDEMPOTENCY_CONFLICT");

    // A new request for the step that is decided.
    const again = await decideOn(fx.head, task.id, body);

    expect(again.status).toBe(409);
    expect(again.body.error!.code).toBe("ALREADY_DECIDED");
  });

  test("THR-005: two simultaneous decisions on one step are settled by the lock: one 200, one 409", async () => {
    if (!handlerReady) return;
    const id = await submitted("Supervisi serentak");
    const task = await taskOf(fx.head, id);
    const body = { decision: "approve", contentSha256: task.contentSha256 };
    const [a, b] = await Promise.all([
      decideOn(fx.head, task.id, body),
      decideOn(fx.head, task.id, body)
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 409]);

    const refused = a.status === 409 ? a : b;

    expect(refused.body.error!.code).toBe("ALREADY_DECIDED");

    const decisions = (await admin()`
      SELECT count(*)::int AS n FROM awcms_ssk_approval_decisions
      WHERE step_id = ${task.id}::uuid
    `) as { n: number }[];

    expect(decisions[0]!.n).toBe(1);
  });

  test("the queue validates its query: a page size outside 10, 25, 50, a long search and a broken cursor are 400", async () => {
    if (!handlerReady) return;

    expect((await queue(fx.head, "limit=7")).status).toBe(400);
    expect((await queue(fx.head, `search=${"x".repeat(101)}`)).status).toBe(
      400
    );
    expect((await queue(fx.head, "cursor=!!!")).status).toBe(400);
    expect((await queue(fx.head, "limit=10&search=ST-")).status).toBe(200);
  });
};

const suite = integrationEnabled ? describe : describe.skip;

suite("ssk approval decision HTTP surface (issue S1/16)", suiteBody);
