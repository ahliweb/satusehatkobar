/**
 * The `/api/v1/ssk/duty-orders*` surface, driven through the REAL route handlers
 * against a real PostgreSQL (issue S1/01) - WORLD-2 of the harness.
 *
 * The handler database is the superuser one, so row level security does not
 * filter here: what this file proves is the API layer's own scope check (the
 * first of the two layers), the 404-with-audit rule and the response shapes.
 * `ssk-rls.integration.test.ts` proves the database layer and that both agree.
 *
 *   TST-033-1  a pegawai asks for a duty order of another unit by id: 404, the
 *              same answer as a missing id, and the attempt is audited.
 *   TST-036-2  the audit row holds no name and no employee number.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";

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
import { POST as setupInitialize } from "../../src/pages/api/v1/setup/initialize";
import { GET as listDutyOrders } from "../../src/pages/api/v1/ssk/duty-orders/index";
import { GET as getDutyOrder } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]";
import { GET as getTimeline } from "../../src/pages/api/v1/ssk/duty-orders/[dutyOrderId]/timeline";

// Built at runtime: GitGuardian scans every committed literal.
const OWNER_PASSWORD = randomBytes(12).toString("hex") + "-Aa1!";

type Envelope<T = unknown> = {
  success: boolean;
  data?: T;
  error?: { code: string; message: string };
};

type Item = {
  id: string;
  trackingCode: string;
  memberCount: number;
  activeRoleLabel: string | null;
};
type Page = { items: Item[]; nextCursor: string | null };

const admin = () => getHandlerAdminSql();
const suite = integrationEnabled ? describe : describe.skip;
let handlerReady = false;

let tenantId = "";
let counter = 0;

/** As seeded below. Not "99 and six more digits": one random id in 740 holds those too. */
const EMPLOYEE_NUMBER = /991000\d\d/;

type Actor = { token: string; userId: string };

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

async function seedActor(
  label: string,
  roleCode: string | null,
  permissionKeys: readonly string[],
  displayName: string
): Promise<Actor & { profileId: string }> {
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
  const token = `ssk-${tag}-${Math.random().toString(36).slice(2)}`;

  await sql`
    INSERT INTO awcms_sessions (tenant_id, identity_id, token_hash, expires_at)
    VALUES (${tenantId}, ${identityId}, ${hashSessionToken(token)}, now() + interval '8 hours')
  `;

  // OD-11: a key that only an official or an institution administrator holds
  // is refused without an enrolled second factor, so the seeded account has one.
  if (needsSecondFactor(permissionKeys)) {
    await enrolSecondFactor(sql, identityId, `${tag}@example.test`);
  }

  if (roleCode) {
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
        reason: "ssk api fixture"
      })
    );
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
  institutionOfficeId: string,
  code: string,
  createdBy: string,
  kind = "bidang"
): Promise<string> {
  // The guard trigger of S1/03 checks the kind against the parent office's unit
  // and derives the level and the institution; the values passed here are overwritten.
  return one(admin()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${officeId}, ${institutionOfficeId}, ${kind}, 'dinas', ${code}, ${createdBy})
    RETURNING id
  `);
}

async function seedOrder(
  unitId: string,
  createdBy: string,
  code: string
): Promise<string> {
  return one(admin()`
    INSERT INTO awcms_ssk_duty_orders
      (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
       starts_on, ends_on, status, current_round, created_by)
    VALUES (${tenantId}, ${code}, ${unitId}, ${`Tugas ${code}`}, ${`Uraian ${code}`},
            'Dasar Contoh', '2027-02-08', '2027-02-09', 'in_review', 1, ${createdBy})
    RETURNING id
  `);
}

function call<T = unknown>(
  handler: Parameters<typeof invoke>[0],
  path: string,
  token: string | null,
  options: { params?: Record<string, string>; query?: string } = {}
) {
  const headers: Record<string, string> = {
    "x-awcms-tenant-id": tenantId
  };

  if (token) {
    headers.authorization = `Bearer ${token}`;
  }

  return invoke<Envelope<T>>(handler, {
    method: "GET",
    path: options.query ? `${path}?${options.query}` : path,
    headers,
    params: options.params,
    locals: { correlationId: "corr-ssk-api" }
  });
}

async function deniedAudits(resourceId: string) {
  const rows = (await admin()`
    SELECT actor_tenant_user_id, severity, resource_id, message, attributes
    FROM awcms_audit_events
    WHERE tenant_id = ${tenantId} AND action = 'ssk.duty_order.read_denied'
      AND resource_id = ${resourceId}
  `) as {
    actor_tenant_user_id: string;
    severity: string;
    resource_id: string;
    message: string;
    attributes: unknown;
  }[];

  return rows;
}

const READ = ["ssk.duty_orders.read"] as const;

type Fixture = {
  creator: Actor & { profileId: string };
  exec: Actor & { profileId: string };
  other: Actor & { profileId: string };
  auditor: Actor;
  noRole: Actor;
  noPermission: Actor;
  orders: { own: string; foreign: string; viaMember: string };
  many: string[];
};

let fx: Fixture;

async function seedFixture(): Promise<Fixture> {
  const creator = await seedActor(
    "creator",
    "ssk_pegawai",
    READ,
    "Pegawai Contoh 01"
  );
  const exec = await seedActor(
    "exec",
    "ssk_pegawai",
    READ,
    "Pegawai Contoh 02"
  );
  const other = await seedActor(
    "other",
    "ssk_pegawai",
    READ,
    "Pegawai Contoh 03"
  );
  const auditor = await seedActor(
    "auditor",
    "ssk_auditor",
    READ,
    "Auditor Contoh 01"
  );
  const noRole = await seedActor("norole", null, [], "Pegawai Contoh 04");
  // A role that holds the permission but is not an SSK product role: no scope at all.
  const noPermission = await seedActor(
    "nopolicy",
    "kasir",
    READ,
    "Pegawai Contoh 05"
  );

  const office0 = await seedOffice("s0", null);
  const office1 = await seedOffice("s1", office0);
  const office3 = await seedOffice("s3", office0);
  // The root unit first: a bidang needs a dinas above it (ALG-007).
  await seedUnit(office0, office0, "S0", creator.userId, "dinas");
  const unit1 = await seedUnit(office1, office0, "S1", creator.userId);
  const unit3 = await seedUnit(office3, office0, "S3", creator.userId);

  for (const [user, office, no] of [
    [creator, office1, "99100001"],
    [exec, office1, "99100002"],
    [other, office3, "99100003"]
  ] as const) {
    const employment = await one(admin()`
      INSERT INTO awcms_hr_employments
        (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
      VALUES (${tenantId}, ${user.profileId}, ${no}, '2026-01-01', ${user.userId})
      RETURNING id
    `);

    await admin()`
      INSERT INTO awcms_hr_employment_terms
        (tenant_id, employment_id, office_id, employment_type, status, effective_from)
      VALUES (${tenantId}, ${employment}, ${office}, 'permanent', 'active', '2026-01-01')
    `;
  }

  const own = await seedOrder(unit1, creator.userId, "CONTOH-API-OWN");
  const foreign = await seedOrder(unit3, other.userId, "CONTOH-API-FOREIGN");
  const viaMember = await seedOrder(unit3, other.userId, "CONTOH-API-MEMBER");
  const execEmployment = await one(admin()`
    SELECT id FROM awcms_hr_employments
    WHERE tenant_id = ${tenantId} AND tenant_user_id = ${exec.userId}
  `);

  await admin()`
    INSERT INTO awcms_ssk_duty_order_members
      (tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_by)
    VALUES (${tenantId}, ${viaMember}, ${execEmployment}, true, 1, ${other.userId})
  `;

  const policyId = await seedPublishedPolicy(admin(), {
    tenantId,
    drafter: creator.userId,
    publisher: other.userId
  });
  const round = await one(admin()`
    INSERT INTO awcms_ssk_duty_order_rounds
      (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
    VALUES (${tenantId}, ${own}, 1, ${policyId}, '{}'::jsonb, ${"c".repeat(64)}, ${creator.userId})
    RETURNING id
  `);

  await admin()`
    INSERT INTO awcms_ssk_approval_steps
      (tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state, opened_at, created_by)
    VALUES (${tenantId}, ${round}, ${own}, 1, 'unit_head', ${unit1}, 'open', now(), ${creator.userId})
  `;

  // Twelve more orders in the auditor's reach, for keyset pagination.
  const many: string[] = [];

  for (let index = 0; index < 12; index += 1) {
    many.push(
      await seedOrder(
        unit3,
        other.userId,
        `CONTOH-API-P${String(index).padStart(2, "0")}`
      )
    );
  }

  return {
    creator,
    exec,
    other,
    auditor,
    noRole,
    noPermission,
    orders: { own, foreign, viaMember },
    many
  };
}

suite("ssk HTTP surface: duty orders (issue S1/01)", () => {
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

  test("default-deny: no token is 401, no SSK permission is 403, on every operation", async () => {
    if (!handlerReady) return;
    const id = fx.orders.own;
    const calls = [
      (token: string | null) =>
        call(listDutyOrders, "/api/v1/ssk/duty-orders", token),
      (token: string | null) =>
        call(getDutyOrder, `/api/v1/ssk/duty-orders/${id}`, token, {
          params: { dutyOrderId: id }
        }),
      (token: string | null) =>
        call(getTimeline, `/api/v1/ssk/duty-orders/${id}/timeline`, token, {
          params: { dutyOrderId: id }
        })
    ];

    for (const run of calls) {
      expect((await run(null)).status).toBe(401);
      expect((await run(fx.noRole.token)).status).toBe(403);
    }
  });

  test("a role that is not an SSK product role holds the permission but reaches no row", async () => {
    if (!handlerReady) return;
    const list = await call<Page>(
      listDutyOrders,
      "/api/v1/ssk/duty-orders",
      fx.noPermission.token
    );

    expect(list.status).toBe(200);
    expect(list.body.data!.items).toEqual([]);
  });

  test("the list answers only the caller's scope, with the contract's item shape", async () => {
    if (!handlerReady) return;
    const creator = await call<Page>(
      listDutyOrders,
      "/api/v1/ssk/duty-orders",
      fx.creator.token
    );

    expect(creator.status).toBe(200);
    expect(creator.body.success).toBe(true);
    expect(creator.body.data!.items.map((item) => item.id)).toEqual([
      fx.orders.own
    ]);

    const item = creator.body.data!.items[0]!;

    expect(Object.keys(item).sort()).toEqual(
      [
        "activeRoleLabel",
        "endsOn",
        "hasCost",
        "id",
        "lastDecisionAt",
        "memberCount",
        "startsOn",
        "status",
        "title",
        "trackingCode",
        "unitName"
      ].sort()
    );
    expect(item.activeRoleLabel).toBe("Atasan unit");

    // An executor reads the order they are assigned to, through the membership.
    const exec = await call<Page>(
      listDutyOrders,
      "/api/v1/ssk/duty-orders",
      fx.exec.token
    );

    expect(exec.body.data!.items.map((entry) => entry.id)).toEqual([
      fx.orders.viaMember
    ]);
    expect(exec.body.data!.items[0]!.memberCount).toBe(1);
  });

  test("keyset pagination walks the auditor's whole scope exactly once, newest first", async () => {
    if (!handlerReady) return;
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;

    do {
      const response: Awaited<ReturnType<typeof call<Page>>> = await call<Page>(
        listDutyOrders,
        "/api/v1/ssk/duty-orders",
        fx.auditor.token,
        { query: `limit=10${cursor ? `&cursor=${cursor}` : ""}` }
      );

      expect(response.status).toBe(200);
      seen.push(...response.body.data!.items.map((entry) => entry.id));
      cursor = response.body.data!.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);

    expect(pages).toBe(2);
    // In the order in which the fixture made them, turned around.
    expect(seen).toEqual(
      [
        fx.orders.own,
        fx.orders.foreign,
        fx.orders.viaMember,
        ...fx.many
      ].reverse()
    );
  });

  test("search by tracking code, status filter and mine", async () => {
    if (!handlerReady) return;
    const byCode = await call<Page>(
      listDutyOrders,
      "/api/v1/ssk/duty-orders",
      fx.auditor.token,
      {
        query: "search=contoh-api-foreign"
      }
    );

    expect(byCode.body.data!.items.map((entry) => entry.id)).toEqual([
      fx.orders.foreign
    ]);

    // A `%` in the search is a literal, not a wildcard.
    const wildcard = await call<Page>(
      listDutyOrders,
      "/api/v1/ssk/duty-orders",
      fx.auditor.token,
      {
        query: "search=%25"
      }
    );

    expect(wildcard.body.data!.items).toEqual([]);

    const draft = await call<Page>(
      listDutyOrders,
      "/api/v1/ssk/duty-orders",
      fx.auditor.token,
      {
        query: "status=draft"
      }
    );

    expect(draft.body.data!.items).toEqual([]);

    const mine = await call<Page>(
      listDutyOrders,
      "/api/v1/ssk/duty-orders",
      fx.auditor.token,
      {
        query: "mine=true"
      }
    );

    expect(mine.body.data!.items).toEqual([]);

    // An order is one's own by having created it or by travelling on it.
    for (const [reader, order] of [
      [fx.creator, fx.orders.own],
      [fx.exec, fx.orders.viaMember]
    ] as const) {
      const page = await call<Page>(
        listDutyOrders,
        "/api/v1/ssk/duty-orders",
        reader.token,
        { query: "mine=true" }
      );

      expect(page.body.data!.items.map((entry) => entry.id)).toEqual([order]);
    }

    // The auditor reads every order and none waits for them; `false` is the whole list.
    for (const [query, waiting] of [
      ["awaitingMe=true", 0],
      ["awaitingMe=false", fx.many.length + 3]
    ] as const) {
      const page = await call<Page>(
        listDutyOrders,
        "/api/v1/ssk/duty-orders",
        fx.auditor.token,
        { query: `limit=50&${query}` }
      );

      expect(page.body.data!.items).toHaveLength(waiting);
    }
  });

  test("invalid parameters are 400", async () => {
    if (!handlerReady) return;
    for (const query of [
      "limit=7",
      "status=bogus",
      "mine=maybe",
      "awaitingMe=maybe",
      "cursor=not-a-cursor"
    ]) {
      const response = await call(
        listDutyOrders,
        "/api/v1/ssk/duty-orders",
        fx.auditor.token,
        {
          query
        }
      );

      expect(response.status).toBe(400);
    }

    const badId = await call(
      getDutyOrder,
      "/api/v1/ssk/duty-orders/nope",
      fx.auditor.token,
      {
        params: { dutyOrderId: "nope" }
      }
    );

    expect(badId.status).toBe(400);
  });

  test("the detail answers in scope with the contract's shape and no person", async () => {
    if (!handlerReady) return;
    const id = fx.orders.own;
    const response = await call<Record<string, unknown>>(
      getDutyOrder,
      `/api/v1/ssk/duty-orders/${id}`,
      fx.creator.token,
      { params: { dutyOrderId: id } }
    );

    expect(response.status).toBe(200);

    const order = response.body.data!;

    expect(order.id).toBe(id);
    expect(order.members).toEqual([]);
    expect(order.destinations).toEqual([]);
    expect(order.activeStep).toMatchObject({
      stepNo: 1,
      roleLabel: "Atasan unit"
    });

    const text = JSON.stringify(response.body);

    expect(text).not.toContain("Pegawai Contoh");
    expect(text).not.toMatch(EMPLOYEE_NUMBER);
  });

  test("TST-033-1: another unit's duty order is 404, identical to a missing id, and audited", async () => {
    if (!handlerReady) return;
    const foreign = fx.orders.foreign;
    const missing = "00000000-0000-4000-8000-0000000000ee";
    const before = (await deniedAudits(foreign)).length;

    const refused = await call<unknown>(
      getDutyOrder,
      `/api/v1/ssk/duty-orders/${foreign}`,
      fx.creator.token,
      { params: { dutyOrderId: foreign } }
    );
    const absent = await call<unknown>(
      getDutyOrder,
      `/api/v1/ssk/duty-orders/${missing}`,
      fx.creator.token,
      { params: { dutyOrderId: missing } }
    );

    expect(refused.status).toBe(404);
    expect(absent.status).toBe(404);
    expect(refused.body.error).toEqual(absent.body.error);
    expect(refused.body.error!.code).toBe("NOT_FOUND");

    const audits = await deniedAudits(foreign);

    expect(audits).toHaveLength(before + 1);
    expect(audits.at(-1)!.actor_tenant_user_id).toBe(fx.creator.userId);
    expect(audits.at(-1)!.severity).toBe("warning");
    // A missing id is audited too: the actor typed it, and the two cases are not told apart.
    expect(await deniedAudits(missing)).toHaveLength(1);
  });

  test("TST-033-1: the timeline of another unit's duty order is 404 and audited; in scope it answers", async () => {
    if (!handlerReady) return;
    const foreign = fx.orders.foreign;
    const own = fx.orders.own;
    const before = (await deniedAudits(foreign)).length;
    const refused = await call(
      getTimeline,
      `/api/v1/ssk/duty-orders/${foreign}/timeline`,
      fx.creator.token,
      {
        params: { dutyOrderId: foreign }
      }
    );

    expect(refused.status).toBe(404);
    expect((await deniedAudits(foreign)).length).toBe(before + 1);

    const allowed = await call<{
      steps: { roleKey: string; holderName: string | null }[];
      events: { kind: string }[];
    }>(
      getTimeline,
      `/api/v1/ssk/duty-orders/${own}/timeline`,
      fx.creator.token,
      {
        params: { dutyOrderId: own }
      }
    );

    expect(allowed.status).toBe(200);
    expect(allowed.body.data!.steps.map((step) => step.roleKey)).toEqual([
      "unit_head"
    ]);
    expect(allowed.body.data!.steps[0]!.holderName).toBeNull();
    expect(allowed.body.data!.events.map((event) => event.kind)).toEqual([
      "created",
      "submitted"
    ]);
  });

  test("TST-036-2: the audit rows hold no name, no employee number and no task text", async () => {
    if (!handlerReady) return;
    const rows = (await admin()`
      SELECT action, resource_type, resource_id, message, attributes
      FROM awcms_audit_events
      WHERE tenant_id = ${tenantId} AND action = 'ssk.duty_order.read_denied'
    `) as { attributes: unknown }[];

    expect(rows.length).toBeGreaterThan(0);

    const text = JSON.stringify(rows);

    for (const forbidden of [
      "Pegawai Contoh",
      "Auditor Contoh",
      "Tugas CONTOH",
      "Uraian CONTOH",
      "CONTOH-API"
    ]) {
      expect(text).not.toContain(forbidden);
    }
    expect(text).not.toMatch(EMPLOYEE_NUMBER);
  });
});
