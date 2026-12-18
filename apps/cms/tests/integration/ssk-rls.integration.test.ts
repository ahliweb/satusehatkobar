/**
 * Satu Sehat Kobar: row level security, the actor context and the guard triggers
 * against a real PostgreSQL, as the least-privilege runtime role with FORCE RLS in
 * force (issue S1/01; sql/9001, sql/9002). WORLD-1 of the harness.
 *
 * Scenario tests, named by the test ids of docs/ssk/spec/requirements.yaml:
 *
 *   TST-033-1  a user asks for a duty order outside their scope: nothing is read,
 *              by the query and by the database alone (cross-unit, cross-institution
 *              and cross-tenant).
 *   TST-033-2  a connection with no user context reads zero rows of every SSK table.
 *   TST-036-1  a decision is found by its tracking code, with actor, time and result.
 *   TST-036-2  an audit row holds no name and no employee number.
 *   SOD-01..04 the separation-of-duty triggers refuse the forbidden attempts, each
 *              next to a positive control that proves the refusal is the guard's.
 *
 * Synthetic data only: "Pegawai Contoh NN", employee numbers beginning with 99,
 * tracking codes beginning with CONTOH-.
 *
 * Gated on `DATABASE_URL` (harness section Gating).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
  assertRejected as assertRejectedByDatabase,
  getAdminSql,
  getRuntimeSql,
  integrationEnabled,
  resetDatabase,
  setupIntegrationDatabase,
  teardownIntegrationDatabase
} from "./harness";
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  getDutyOrder,
  getDutyOrderTimeline,
  listDutyOrders
} from "../../src/modules/ssk/application/duty-order-directory";
import {
  enterSskActorContext,
  type SskActorContext
} from "../../src/modules/ssk/application/ssk-actor-context";
import { recordDutyOrderReadDenied } from "../../src/modules/ssk/application/ssk-audit-log";
import { seedDocumentNumber } from "./ssk-issuance-fixtures";

const suite = integrationEnabled ? describe : describe.skip;

const TENANT_A = "a1780000-0000-4000-8000-00000000000a";
const TENANT_B = "a1780000-0000-4000-8000-00000000000b";
const HASH_1 = "a".repeat(64);
const HASH_2 = "b".repeat(64);

const SSK_TABLES = [
  "awcms_ssk_units",
  "awcms_ssk_office_holders",
  "awcms_ssk_agendas",
  "awcms_ssk_agenda_events",
  "awcms_ssk_duty_orders",
  "awcms_ssk_duty_order_members",
  "awcms_ssk_duty_order_rounds",
  "awcms_ssk_approval_steps",
  "awcms_ssk_approval_decisions",
  "awcms_ssk_documents"
] as const;

/**
 * The one table of the list above the runtime role may delete from (S1/12): the
 * executors of a draft are replaced as a set. A guard of `sql/9013` refuses the
 * delete unless the order is a draft or returned and the caller is its creator; the
 * test `ssk-duty-order-db` proves that refusal.
 */
const DELETABLE_BY_RUNTIME_ROLE = new Set<string>([
  "awcms_ssk_duty_order_members"
]);

/**
 * The only tables the background role `awcms_worker` may read: the scanner of the
 * signed scans (`ssk:files:scan`, sql/9025) reads the files and their documents. Every
 * other SSK table stays unreadable to it; the exact column grants are pinned in
 * `WORKER_COLUMN_GRANTS` and proved in ssk-file-scan.integration.test.ts.
 *
 * Since `sql/9026` (S1/24) the exit export also reads the exported columns of sixteen
 * more tables, by COLUMN grant only (never a table-wide privilege, so this probe, which
 * asks for the table-wide one, stays false for them). Which columns, and that the cost
 * lines, the round parts and the staff positions stay closed, is proved in
 * ssk-export.integration.test.ts.
 */
const READABLE_BY_WORKER_ROLE = new Set<string>([
  "awcms_ssk_document_files",
  "awcms_ssk_documents"
]);

/** Pins WHY the database refused, so a test cannot pass on an unrelated failure. */
async function assertRejected(
  promise: Promise<unknown>,
  expected: RegExp
): Promise<void> {
  const error = await assertRejectedByDatabase(promise, String(expected));
  resetDatabaseCircuitBreakerForTests();
  const text = `${error.message} ${String((error as { errno?: unknown }).errno ?? "")}`;
  expect(text).toMatch(expected);
}

class Rollback extends Error {}

/** Runs `fn` in a runtime-role tenant transaction and ALWAYS rolls it back. */
async function rolledBack<T>(
  tenantId: string,
  fn: (tx: Bun.TransactionSQL) => Promise<T>
): Promise<T> {
  let result: T | undefined;

  try {
    await withTenantOrThrow(getRuntimeSql(), tenantId, async (tx) => {
      result = await fn(tx);
      throw new Rollback("rollback");
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  }

  return result as T;
}

type World = {
  // Offices of institution A (a dinas) and of institution C (a puskesmas).
  units: Record<"a0" | "a1" | "a2" | "a3" | "c0", string>;
  users: Record<
    "creator" | "exec" | "other" | "head" | "auditor" | "bUser",
    string
  >;
  employments: Record<"creator" | "exec" | "other", string>;
  holders: {
    head: string;
    headAdmin: string;
    execSecretary: string;
    creatorUnitHead: string;
  };
  agendas: { a1: string; a3: string; c0: string };
  orders: Record<
    "d1" | "d2" | "d3" | "d4" | "d5" | "d6" | "d7" | "c1" | "b1",
    string
  >;
  rounds: { d1: string; d4: string; d5: string; d6: string; d7: string };
  steps: { d1s1: string; d1s2: string; d4s1: string; d5s1: string };
};

let world: World;
let counter = 0;

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

async function seedUser(
  tenantId: string,
  tag: string,
  displayName: string
): Promise<{ userId: string; profileId: string }> {
  const sql = getAdminSql();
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

  return { userId, profileId };
}

async function seedOffice(
  tenantId: string,
  code: string,
  parent: string | null
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
    VALUES (${tenantId}, ${code}, ${`Kantor ${code}`}, ${parent})
    RETURNING id
  `);
}

async function seedEmployment(
  tenantId: string,
  user: { userId: string; profileId: string },
  officeId: string,
  number: string
): Promise<string> {
  const sql = getAdminSql();
  const id = await one(sql`
    INSERT INTO awcms_hr_employments
      (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
    VALUES (${tenantId}, ${user.profileId}, ${number}, '2026-01-01', ${user.userId})
    RETURNING id
  `);

  await sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from)
    VALUES (${tenantId}, ${id}, ${officeId}, 'permanent', 'active', '2026-01-01')
  `;

  return id;
}

async function grantRole(
  tenantId: string,
  userId: string,
  roleCode: string
): Promise<void> {
  const sql = getAdminSql();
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

  await sql`
    INSERT INTO awcms_access_policies (tenant_id, tenant_user_id, role_id, scope_id)
    VALUES (${tenantId}, ${userId}, ${roleId}, ${tenantId})
  `;
}

async function seedUnit(
  tenantId: string,
  officeId: string,
  institutionOfficeId: string,
  kind: string,
  code: string,
  createdBy: string
): Promise<string> {
  // The kind must sit under the parent office's unit kind (ALG-007, S1/03): the
  // level and the institution are derived by the guard trigger, so the two
  // values passed for them are overwritten with the same result.
  return one(getAdminSql()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${officeId}, ${institutionOfficeId}, ${kind}, 'dinas', ${code}, ${createdBy})
    RETURNING id
  `);
}

async function seedAgenda(
  tenantId: string,
  unitId: string,
  createdBy: string,
  title: string
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_ssk_agendas
      (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
    VALUES (${tenantId}, ${unitId}, ${title}, '2027-02-08T01:00:00Z', '2027-02-08T09:00:00Z',
            'Lokasi Contoh', ${createdBy})
    RETURNING id
  `);
}

async function seedOrder(
  tenantId: string,
  unitId: string,
  createdBy: string,
  code: string
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_ssk_duty_orders
      (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
       starts_on, ends_on, status, current_round, created_by)
    VALUES (${tenantId}, ${code}, ${unitId}, ${`Tugas ${code}`}, ${`Uraian ${code}`},
            'Dasar Contoh', '2027-02-08', '2027-02-09', 'in_review', 1, ${createdBy})
    RETURNING id
  `);
}

/** A published flow and a published template: a round and a document name them by foreign key (sql/9007). */
let fixturePolicyId = "";
let fixtureTemplateId = "";

async function seedRound(
  tenantId: string,
  orderId: string,
  createdBy: string
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_ssk_duty_order_rounds
      (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
    VALUES (${tenantId}, ${orderId}, 1, ${fixturePolicyId}, '{}'::jsonb, ${HASH_1}, ${createdBy})
    RETURNING id
  `);
}

async function seedStep(
  tenantId: string,
  roundId: string,
  orderId: string,
  stepNo: number,
  roleKey: string,
  unitId: string,
  state: string,
  createdBy: string
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_ssk_approval_steps
      (tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state, opened_at, created_by)
    VALUES (${tenantId}, ${roundId}, ${orderId}, ${stepNo}, ${roleKey}, ${unitId}, ${state},
            ${state === "open" ? new Date().toISOString() : null}, ${createdBy})
    RETURNING id
  `);
}

async function seedHolder(
  tenantId: string,
  unitId: string,
  roleKey: string,
  userId: string,
  createdBy: string
): Promise<string> {
  counter += 1;

  return one(getAdminSql()`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref, effective_from, created_by)
    VALUES (${tenantId}, ${unitId}, ${roleKey}, ${userId}, 'definitive',
            ${`CONTOH/SK/${counter}`}, '2026-01-01T00:00:00Z', ${createdBy})
    RETURNING id
  `);
}

async function seedMember(
  tenantId: string,
  orderId: string,
  employmentId: string,
  createdBy: string,
  lead: boolean
): Promise<void> {
  await getAdminSql()`
    INSERT INTO awcms_ssk_duty_order_members
      (tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_by)
    VALUES (${tenantId}, ${orderId}, ${employmentId}, ${lead}, 1, ${createdBy})
  `;
}

async function seedWorld(): Promise<World> {
  const sql = getAdminSql();

  for (const [id, code] of [
    [TENANT_A, "ssk-a"],
    [TENANT_B, "ssk-b"]
  ] as const) {
    await sql`
      INSERT INTO awcms_tenants (id, tenant_code, tenant_name)
      VALUES (${id}, ${code}, ${`Tenant ${code}`})
    `;
  }

  const creator = await seedUser(TENANT_A, "creator", "Pegawai Contoh 01");
  const exec = await seedUser(TENANT_A, "exec", "Pegawai Contoh 02");
  const other = await seedUser(TENANT_A, "other", "Pegawai Contoh 03");
  const head = await seedUser(TENANT_A, "head", "Pejabat Contoh 01");
  const auditor = await seedUser(TENANT_A, "auditor", "Auditor Contoh 01");
  const bUser = await seedUser(TENANT_B, "buser", "Pegawai Contoh 09");

  fixturePolicyId = await seedPublishedPolicy(sql, {
    tenantId: TENANT_A,
    drafter: creator.userId,
    publisher: other.userId
  });
  fixtureTemplateId = await seedPublishedTemplate(sql, {
    tenantId: TENANT_A,
    drafter: creator.userId,
    publisher: other.userId
  });

  // Institution A (a dinas): a0 > a1 > a2, a0 > a3. Institution C: c0, a second top
  // unit with no office parent. It is a `dinas` kind because a puskesmas must sit under
  // a dinas in the office tree (S1/03), and that would put it inside A's subtree.
  const oa0 = await seedOffice(TENANT_A, "a0", null);
  const oa1 = await seedOffice(TENANT_A, "a1", oa0);
  const oa2 = await seedOffice(TENANT_A, "a2", oa1);
  const oa3 = await seedOffice(TENANT_A, "a3", oa0);
  const oc0 = await seedOffice(TENANT_A, "c0", null);
  const ob0 = await seedOffice(TENANT_B, "b0", null);

  const units = {
    a0: await seedUnit(TENANT_A, oa0, oa0, "dinas", "A0", creator.userId),
    a1: await seedUnit(TENANT_A, oa1, oa0, "sekretariat", "A1", creator.userId),
    a2: await seedUnit(TENANT_A, oa2, oa0, "subbagian", "A2", creator.userId),
    a3: await seedUnit(TENANT_A, oa3, oa0, "bidang", "A3", creator.userId),
    c0: await seedUnit(TENANT_A, oc0, oc0, "dinas", "C0", creator.userId)
  };
  const unitB = await seedUnit(TENANT_B, ob0, ob0, "dinas", "B0", bUser.userId);

  const employments = {
    creator: await seedEmployment(TENANT_A, creator, oa1, "99000001"),
    exec: await seedEmployment(TENANT_A, exec, oa2, "99000002"),
    other: await seedEmployment(TENANT_A, other, oa3, "99000003")
  };
  await seedEmployment(TENANT_B, bUser, ob0, "99000009");

  for (const [user, role] of [
    [creator.userId, "ssk_pegawai"],
    [exec.userId, "ssk_pegawai"],
    [other.userId, "ssk_pegawai"],
    [head.userId, "ssk_pejabat"],
    [auditor.userId, "ssk_auditor"]
  ] as const) {
    await grantRole(TENANT_A, user, role);
  }
  await grantRole(TENANT_B, bUser.userId, "ssk_pegawai");

  const holders = {
    head: await seedHolder(
      TENANT_A,
      units.a1,
      "unit_head",
      head.userId,
      creator.userId
    ),
    // The same person holds a second office, so that one person can be asked twice.
    headAdmin: await seedHolder(
      TENANT_A,
      units.a1,
      "admin_head",
      head.userId,
      creator.userId
    ),
    execSecretary: await seedHolder(
      TENANT_A,
      units.a1,
      "secretary",
      exec.userId,
      creator.userId
    ),
    // The creator of D4 also holds an office (a different unit), for SOD-01.
    creatorUnitHead: await seedHolder(
      TENANT_A,
      units.a3,
      "unit_head",
      creator.userId,
      creator.userId
    )
  };

  const agendas = {
    a1: await seedAgenda(
      TENANT_A,
      units.a1,
      creator.userId,
      "Agenda Contoh A1"
    ),
    a3: await seedAgenda(TENANT_A, units.a3, other.userId, "Agenda Contoh A3"),
    c0: await seedAgenda(TENANT_A, units.c0, other.userId, "Agenda Contoh C0")
  };

  // d1: unit a1, created by creator, executor exec, awaiting head (unit_head a1).
  // d2: unit a3, created by other. d3: unit a2, created by creator.
  // d4: unit a1, created by head (SOD-01). d5: unit a1, created by other, exec is an
  // executor and holds the open secretary step (SOD-02). c1: institution C. b1: tenant B.
  const orders = {
    d1: await seedOrder(TENANT_A, units.a1, creator.userId, "CONTOH-D1"),
    d2: await seedOrder(TENANT_A, units.a3, other.userId, "CONTOH-D2"),
    d3: await seedOrder(TENANT_A, units.a2, creator.userId, "CONTOH-D3"),
    d4: await seedOrder(TENANT_A, units.a1, head.userId, "CONTOH-D4"),
    d5: await seedOrder(TENANT_A, units.a1, other.userId, "CONTOH-D5"),
    // d6: created by other, already approved by head (a recorded decision) and issued.
    d6: await seedOrder(TENANT_A, units.a1, other.userId, "CONTOH-D6"),
    // d7: created by other, approved by head and NOT issued: the order the tests of
    // issuing write a document for (a document is written once per order).
    d7: await seedOrder(TENANT_A, units.a1, other.userId, "CONTOH-D7"),
    c1: await seedOrder(TENANT_A, units.c0, other.userId, "CONTOH-C1"),
    b1: await seedOrder(TENANT_B, unitB, bUser.userId, "CONTOH-B1")
  };

  await getAdminSql()`
    INSERT INTO awcms_ssk_agenda_events (tenant_id, agenda_id, to_status, created_by)
    VALUES (${TENANT_A}, ${agendas.a1}, 'draft', ${creator.userId})
  `;
  await seedMember(TENANT_A, orders.d1, employments.exec, creator.userId, true);
  await seedMember(TENANT_A, orders.d5, employments.exec, other.userId, true);

  const rounds = {
    d1: await seedRound(TENANT_A, orders.d1, creator.userId),
    d4: await seedRound(TENANT_A, orders.d4, head.userId),
    d5: await seedRound(TENANT_A, orders.d5, other.userId)
  };
  const steps = {
    d1s1: await seedStep(
      TENANT_A,
      rounds.d1,
      orders.d1,
      1,
      "unit_head",
      units.a1,
      "open",
      creator.userId
    ),
    d1s2: await seedStep(
      TENANT_A,
      rounds.d1,
      orders.d1,
      2,
      "admin_head",
      units.a1,
      "waiting",
      creator.userId
    ),
    d4s1: await seedStep(
      TENANT_A,
      rounds.d4,
      orders.d4,
      1,
      "unit_head",
      units.a1,
      "open",
      head.userId
    ),
    d5s1: await seedStep(
      TENANT_A,
      rounds.d5,
      orders.d5,
      1,
      "secretary",
      units.a1,
      "open",
      other.userId
    )
  };

  const d6Round = await seedRound(TENANT_A, orders.d6, other.userId);
  const d6Step = await seedStep(
    TENANT_A,
    d6Round,
    orders.d6,
    1,
    "unit_head",
    units.a1,
    "open",
    other.userId
  );

  // The guards fire for the admin connection too, so this is a valid decision.
  await getAdminSql()`
    INSERT INTO awcms_ssk_approval_decisions
      (tenant_id, round_id, step_id, decided_by, office_holder_id, decision,
       content_sha256, created_by)
    VALUES (${TENANT_A}, ${d6Round}, ${d6Step}, ${head.userId},
            ${holders.head}, 'approve', ${HASH_1}, ${head.userId})
  `;
  await getAdminSql()`
    UPDATE awcms_ssk_approval_steps SET state = 'approved' WHERE id = ${d6Step}
  `;
  // A document is written only for an approved order (sql/9018, TST-016-2).
  await getAdminSql()`
    UPDATE awcms_ssk_duty_orders SET status = 'approved', row_version = row_version + 1
    WHERE id = ${orders.d6}
  `;
  const d6Number = await seedDocumentNumber(getAdminSql(), {
    tenantId: TENANT_A,
    unitId: units.a1,
    createdBy: other.userId
  });
  await getAdminSql()`
    INSERT INTO awcms_ssk_documents
      (tenant_id, duty_order_id, round_id, document_type, number_id, template_id,
       content_snapshot, content_sha256, dated_on, issuance_mode, created_by)
    VALUES (${TENANT_A}, ${orders.d6}, ${d6Round}, 'st', ${d6Number}::uuid, ${fixtureTemplateId},
            '{"nomor":"CONTOH/006"}'::jsonb, ${HASH_1}, '2027-02-01', 'paper', ${other.userId})
  `;

  // d7: the same approval as d6 (head decided), and no document yet.
  const d7Round = await seedRound(TENANT_A, orders.d7, other.userId);
  const d7Step = await seedStep(
    TENANT_A,
    d7Round,
    orders.d7,
    1,
    "unit_head",
    units.a1,
    "open",
    other.userId
  );

  await getAdminSql()`
    INSERT INTO awcms_ssk_approval_decisions
      (tenant_id, round_id, step_id, decided_by, office_holder_id, decision,
       content_sha256, created_by)
    VALUES (${TENANT_A}, ${d7Round}, ${d7Step}, ${head.userId},
            ${holders.head}, 'approve', ${HASH_1}, ${head.userId})
  `;
  await getAdminSql()`
    UPDATE awcms_ssk_approval_steps SET state = 'approved' WHERE id = ${d7Step}
  `;
  await getAdminSql()`
    UPDATE awcms_ssk_duty_orders SET status = 'approved', row_version = row_version + 1
    WHERE id = ${orders.d7}
  `;

  return {
    units,
    users: {
      creator: creator.userId,
      exec: exec.userId,
      other: other.userId,
      head: head.userId,
      auditor: auditor.userId,
      bUser: bUser.userId
    },
    employments,
    holders,
    agendas,
    orders,
    rounds: { ...rounds, d6: d6Round, d7: d7Round },
    steps
  };
}

/** Raw settings, independent of the application code that normally writes them. */
async function setContext(
  tx: Bun.TransactionSQL,
  context: {
    actor?: string;
    all?: boolean;
    units?: string[];
    own?: boolean;
    orders?: string[];
    probe?: boolean;
  }
): Promise<void> {
  const settings: [string, string][] = [
    ["ssk.actor_id", context.actor ?? ""],
    ["ssk.scope_all", context.all ? "on" : ""],
    ["ssk.scope_units", (context.units ?? []).join(",")],
    ["ssk.scope_own", context.own ? "on" : ""],
    ["ssk.scope_duty_orders", (context.orders ?? []).join(",")],
    ["ssk.probe", context.probe ? "on" : ""]
  ];

  for (const [name, value] of settings) {
    await tx`SELECT set_config(${name}, ${value}, true)`;
  }
}

async function ids(
  tx: Bun.SQL,
  table: (typeof SSK_TABLES)[number]
): Promise<string[]> {
  const rows = (await tx`SELECT id FROM ${tx(table)}`) as { id: string }[];

  return rows.map((row) => row.id).sort();
}

const sorted = (values: string[]) => [...values].sort();

/** Duty order ids an actor reads under the real context, by the API's query and by RLS alone. */
async function readAsActor(
  tenantId: string,
  userId: string,
  permissionKey = "ssk.duty_orders.read"
): Promise<{
  viaApi: string[];
  viaPolicyOnly: string[];
  viaPredicateOnly: string[];
}> {
  const runtime = await withTenantOrThrow(
    getRuntimeSql(),
    tenantId,
    async (tx) => {
      const ctx = await enterSskActorContext(tx, {
        tenantId,
        tenantUserId: userId,
        permissionKey
      });
      const page = await listDutyOrders(tx, ctx, { mine: false, limit: 50 });
      const policyOnly = await ids(tx, "awcms_ssk_duty_orders");

      return {
        viaApi: page.items.map((item) => item.id),
        viaPolicyOnly: policyOnly
      };
    }
  );
  // The same API query on a connection that bypasses RLS: the API's own predicate.
  const predicateOnly = await withTenantOrThrow(
    getAdminSql(),
    tenantId,
    async (tx) => {
      const ctx = await enterSskActorContext(tx, {
        tenantId,
        tenantUserId: userId,
        permissionKey
      });
      const page = await listDutyOrders(tx, ctx, { mine: false, limit: 50 });

      return page.items.map((item) => item.id);
    }
  );

  return {
    viaApi: sorted(runtime.viaApi),
    viaPolicyOnly: sorted(runtime.viaPolicyOnly),
    viaPredicateOnly: sorted(predicateOnly)
  };
}

suite("ssk: row level security, actor context and guards (WORLD-1)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedWorld();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  test("the fixture is not vacuous: the admin connection sees rows in every SSK table", async () => {
    for (const table of SSK_TABLES) {
      const rows =
        (await getAdminSql()`SELECT count(*)::int AS n FROM ${getAdminSql()(table)}`) as {
          n: number;
        }[];

      expect(rows[0]!.n).toBeGreaterThan(0);
    }
  });

  // --- TST-033-2 ---------------------------------------------------------------------

  describe("TST-033-2: a connection with no user context reads zero rows", () => {
    test("the tenant alone opens nothing, in any SSK table", async () => {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        for (const table of SSK_TABLES) {
          expect(await ids(tx, table)).toEqual([]);
        }
      });
    });

    test("an empty or cleared context opens nothing", async () => {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        await setContext(tx, {});

        for (const table of SSK_TABLES) {
          expect(await ids(tx, table)).toEqual([]);
        }
      });
    });

    test("an actor with no scope reads no duty order, agenda, step, member or decision", async () => {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        await setContext(tx, { actor: world.users.creator });

        for (const table of [
          "awcms_ssk_duty_orders",
          "awcms_ssk_agendas",
          "awcms_ssk_agenda_events",
          "awcms_ssk_duty_order_members",
          "awcms_ssk_duty_order_rounds",
          "awcms_ssk_approval_steps",
          "awcms_ssk_approval_decisions",
          "awcms_ssk_documents"
        ] as const) {
          expect(await ids(tx, table)).toEqual([]);
        }
      });
    });

    test("a write with no actor context is refused", async () => {
      await assertRejected(
        withTenantOrThrow(
          getRuntimeSql(),
          TENANT_A,
          (tx) => tx`
            INSERT INTO awcms_ssk_duty_orders
              (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
               starts_on, ends_on, created_by)
            VALUES (${TENANT_A}, 'CONTOH-X1', ${world.units.a1}, 't', 't', 'b',
                    '2027-03-01', '2027-03-02', ${world.users.creator})
          `
        ),
        /row-level security|violates row-level/i
      );
    });
  });

  // --- TST-033-1 ---------------------------------------------------------------------

  describe("TST-033-1: reads outside the actor's scope return nothing", () => {
    test("a pegawai reads the duty orders they created or execute, and no one else's", async () => {
      const creator = await readAsActor(TENANT_A, world.users.creator);
      const exec = await readAsActor(TENANT_A, world.users.exec);
      const other = await readAsActor(TENANT_A, world.users.other);

      // creator created d1, d3; exec is an executor of d1 and d5; other created d2, d5, c1.
      expect(creator.viaApi).toEqual(
        sorted([world.orders.d1, world.orders.d3])
      );
      expect(exec.viaApi).toEqual(sorted([world.orders.d1, world.orders.d5]));
      expect(other.viaApi).toEqual(
        sorted([
          world.orders.d2,
          world.orders.d5,
          world.orders.d6,
          world.orders.d7,
          world.orders.c1
        ])
      );
    });

    test("a step holder reads the duty orders whose step they hold, and no others", async () => {
      const head = await readAsActor(TENANT_A, world.users.head);

      // head holds unit_head of a1: d1 and d4 (open) and d6, d7 (decided). Not d2, d3, d5, c1.
      expect(head.viaApi).toEqual(
        sorted([
          world.orders.d1,
          world.orders.d4,
          world.orders.d6,
          world.orders.d7
        ])
      );
    });

    test("the auditor reads every duty order of the tenant, and not another tenant's", async () => {
      const auditor = await readAsActor(TENANT_A, world.users.auditor);

      expect(auditor.viaApi).toEqual(
        sorted([
          world.orders.d1,
          world.orders.d2,
          world.orders.d3,
          world.orders.d4,
          world.orders.d5,
          world.orders.d6,
          world.orders.d7,
          world.orders.c1
        ])
      );
      expect(auditor.viaApi).not.toContain(world.orders.b1);
    });

    test("the API predicate and the policy agree, for every actor", async () => {
      for (const user of Object.values(world.users)) {
        const tenantId = user === world.users.bUser ? TENANT_B : TENANT_A;
        const read = await readAsActor(tenantId, user);

        expect(read.viaPolicyOnly).toEqual(read.viaApi);
        expect(read.viaPredicateOnly).toEqual(read.viaApi);
      }
    });

    test("a tenant B user reads only tenant B, and has no tenant A role", async () => {
      const read = await readAsActor(TENANT_B, world.users.bUser);

      expect(read.viaApi).toEqual([world.orders.b1]);
    });

    test("scope_all in tenant B still reads nothing of tenant A (the tenant wall is separate)", async () => {
      await withTenantOrThrow(getRuntimeSql(), TENANT_B, async (tx) => {
        await setContext(tx, { actor: world.users.bUser, all: true });

        expect(await ids(tx, "awcms_ssk_duty_orders")).toEqual([
          world.orders.b1
        ]);
        expect(await ids(tx, "awcms_ssk_units")).toHaveLength(1);
      });
    });

    test("unit scope: the unit and its descendants, not a sibling, not another institution", async () => {
      // Under the agendas permission a pegawai has unit scope (access.yaml).
      const read = async (userId: string) =>
        withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
          await enterSskActorContext(tx, {
            tenantId: TENANT_A,
            tenantUserId: userId,
            permissionKey: "ssk.agendas.read"
          });

          return ids(tx, "awcms_ssk_agendas");
        });

      // creator works in a1 (children: a2): sees the a1 agenda, not a3, not the institution C one.
      expect(await read(world.users.creator)).toEqual([world.agendas.a1]);
      // other works in a3: sees only a3.
      expect(await read(world.users.other)).toEqual([world.agendas.a3]);
      // exec works in a2 (a leaf): sees nothing of a1 (an ancestor) or a3.
      expect(await read(world.users.exec)).toEqual([]);
    });

    test("the detail read answers null outside the scope, exactly like a missing id", async () => {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        const ctx = await enterSskActorContext(tx, {
          tenantId: TENANT_A,
          tenantUserId: world.users.other,
          permissionKey: "ssk.duty_orders.read"
        });

        expect(await getDutyOrder(tx, ctx, world.orders.d1)).toBeNull();
        expect(
          await getDutyOrder(tx, ctx, "00000000-0000-4000-8000-0000000000ff")
        ).toBeNull();
        expect(await getDutyOrder(tx, ctx, world.orders.d2)).not.toBeNull();
        // The timeline of an order outside the scope is empty under the policies too.
        const timeline = await getDutyOrderTimeline(tx, ctx, world.orders.d1);

        expect(timeline.steps).toEqual([]);
      });
    });

    test("the detail response masks the employee number and carries no cost figure", async () => {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        const ctx = await enterSskActorContext(tx, {
          tenantId: TENANT_A,
          tenantUserId: world.users.auditor,
          permissionKey: "ssk.duty_orders.read"
        });
        const order = await getDutyOrder(tx, ctx, world.orders.d1);
        const text = JSON.stringify(order);

        // Since S1/12 the detail names the executors (REQ-007) but the employee
        // number is masked (REQ-035) and no cost figure is ever in it (REQ-034).
        expect(order?.members.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/99\d{6}/);
        expect(text).not.toMatch(/unitPrice|amount|costLines/);
        for (const member of order?.members ?? []) {
          expect(member.nipMasked ?? "").not.toMatch(/\d/);
        }
      });
    });

    test("a write into a unit outside the scope is refused, inside it is accepted", async () => {
      const insert = (unitId: string) =>
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, {
            actor: world.users.creator,
            units: [world.units.a1, world.units.a2]
          });
          await tx`
            INSERT INTO awcms_ssk_duty_orders
              (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
               starts_on, ends_on, created_by)
            VALUES (${TENANT_A}, ${`CONTOH-W${++counter}`}, ${unitId}, 't', 't', 'b',
                    '2027-03-01', '2027-03-02', ${world.users.creator})
          `;
        });

      await insert(world.units.a1);
      await assertRejected(insert(world.units.a3), /row-level security/i);
    });

    test("a write under tenant A with a row of tenant B is refused by the tenant policy", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.creator, all: true });
          await tx`
            INSERT INTO awcms_ssk_duty_orders
              (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
               starts_on, ends_on, created_by)
            VALUES (${TENANT_B}, 'CONTOH-X2', ${world.units.a1}, 't', 't', 'b',
                    '2027-03-01', '2027-03-02', ${world.users.creator})
          `;
        }),
        /row-level security|violates/i
      );
    });
  });

  // --- 404 and audit -----------------------------------------------------------------

  describe("a refused read is audited with identifiers only (TST-033-1, TST-036-2)", () => {
    test("the audit row names the id and the permission, and no person", async () => {
      await withTenantOrThrow(getAdminSql(), TENANT_A, (tx) =>
        recordDutyOrderReadDenied(
          tx,
          { tenantId: TENANT_A, actorTenantUserId: world.users.other },
          world.orders.d1,
          { operationId: "sskDutyOrderGet" }
        )
      );

      const rows = (await getAdminSql()`
        SELECT action, resource_type, resource_id, severity, message, attributes
        FROM awcms_audit_events
        WHERE tenant_id = ${TENANT_A} AND action = 'ssk.duty_order.read_denied'
      `) as {
        action: string;
        resource_id: string;
        severity: string;
        message: string;
        attributes: unknown;
      }[];

      expect(rows).toHaveLength(1);
      expect(rows[0]!.resource_id).toBe(world.orders.d1);
      expect(rows[0]!.severity).toBe("warning");

      const text = JSON.stringify(rows[0]);

      expect(text).toContain("ssk.duty_orders.read");
      for (const forbidden of [
        "Pegawai Contoh",
        "Pejabat Contoh",
        "Tugas CONTOH",
        "Uraian CONTOH",
        "CONTOH-D1",
        "99000001",
        "99000002"
      ]) {
        expect(text).not.toContain(forbidden);
      }
      expect(text).not.toMatch(/99\d{6}/);
    });
  });

  // --- TST-036-1 ---------------------------------------------------------------------

  describe("TST-036-1: a decision is found by its tracking code", () => {
    test("the auditor finds the order by code, and the timeline shows the decision with time and result", async () => {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        const ctx = await enterSskActorContext(tx, {
          tenantId: TENANT_A,
          tenantUserId: world.users.auditor,
          permissionKey: "ssk.duty_orders.read"
        });
        const found = await listDutyOrders(tx, ctx, {
          mine: false,
          limit: 10,
          search: "contoh-d6"
        });

        expect(found.items).toHaveLength(1);
        expect(found.items[0]!.id).toBe(world.orders.d6);

        const timeline = await getDutyOrderTimeline(tx, ctx, world.orders.d6);
        const decision = timeline.events.find(
          (event) => event.kind === "decision"
        );

        expect(decision).toBeDefined();
        expect(decision!.summary).toBe("Disetujui");
        expect(decision!.round).toBe(1);
        expect(Number.isNaN(Date.parse(decision!.at))).toBe(false);
        expect(timeline.steps[0]!.state).toBe("approved");
        expect(timeline.events.map((event) => event.kind)).toEqual([
          "created",
          "submitted",
          "decision",
          "issued"
        ]);
        // The steps name the official who holds or decided them (S1/15, contract
        // `holderName`); an employee number never appears.
        expect(timeline.steps[0]!.holderName).toBe("Pejabat Contoh 01");
        expect(JSON.stringify(timeline)).not.toMatch(/99\d{6}/);
      });

      // The decider, who holds the step office, finds it too (the probe).
      const head = await readAsActor(TENANT_A, world.users.head);

      expect(head.viaApi).toContain(world.orders.d6);
    });
  });

  // --- Guards ------------------------------------------------------------------------

  describe("guard triggers", () => {
    const decide = (
      tx: Bun.TransactionSQL,
      input: {
        round: string;
        step: string;
        by: string;
        holder: string;
        hash?: string;
        decision?: string;
      }
    ) => tx`
      INSERT INTO awcms_ssk_approval_decisions
        (tenant_id, round_id, step_id, decided_by, office_holder_id, decision,
         reason, content_sha256, created_by)
      VALUES (${TENANT_A}, ${input.round}, ${input.step}, ${input.by}, ${input.holder},
              ${input.decision ?? "approve"}, NULL, ${input.hash ?? HASH_1}, ${input.by})
    `;

    test("positive control: the holder of the step office decides the open step", async () => {
      await rolledBack(TENANT_A, async (tx) => {
        await setContext(tx, {
          actor: world.users.head,
          orders: [world.orders.d1]
        });
        await decide(tx, {
          round: world.rounds.d1,
          step: world.steps.d1s1,
          by: world.users.head,
          holder: world.holders.head
        });
      });
    });

    test("SOD-01: the creator of the duty order cannot decide it", async () => {
      // d4 was created by head, and head holds the open unit_head step of d4.
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await decide(tx, {
            round: world.rounds.d4,
            step: world.steps.d4s1,
            by: world.users.head,
            holder: world.holders.head
          });
        }),
        /SOD-01/
      );
    });

    test("SOD-02: an executor cannot decide the duty order they are assigned to", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.exec, all: true });
          await decide(tx, {
            round: world.rounds.d5,
            step: world.steps.d5s1,
            by: world.users.exec,
            holder: world.holders.execSecretary
          });
        }),
        /SOD-02/
      );
    });

    test("SOD-03: one person decides at most once per round", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await decide(tx, {
            round: world.rounds.d1,
            step: world.steps.d1s1,
            by: world.users.head,
            holder: world.holders.head
          });
          // The first decision is accepted; the step moves on and head is asked again.
          await tx`UPDATE awcms_ssk_approval_steps SET state = 'approved' WHERE id = ${world.steps.d1s1}`;
          await tx`UPDATE awcms_ssk_approval_steps SET state = 'open', opened_at = now() WHERE id = ${world.steps.d1s2}`;
          await decide(tx, {
            round: world.rounds.d1,
            step: world.steps.d1s2,
            by: world.users.head,
            holder: world.holders.headAdmin
          });
        }),
        /SOD-03|duplicate key|round_person/i
      );
    });

    test("the content the decider saw must be the content of the round", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await decide(tx, {
            round: world.rounds.d1,
            step: world.steps.d1s1,
            by: world.users.head,
            holder: world.holders.head,
            hash: HASH_2
          });
        }),
        /content seen by the decider/
      );
    });

    test("the office used must be the decider's own, for this step's office", async () => {
      // The secretary office of exec used by head, on the unit_head step.
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await decide(tx, {
            round: world.rounds.d1,
            step: world.steps.d1s1,
            by: world.users.head,
            holder: world.holders.execSecretary
          });
        }),
        /does not hold the office/
      );
    });

    test("a revoked office does not decide", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await tx`
            UPDATE awcms_ssk_office_holders
            SET revoked_at = now(), revoke_reason = 'dicabut'
            WHERE id = ${world.holders.head}
          `;
          await decide(tx, {
            round: world.rounds.d1,
            step: world.steps.d1s1,
            by: world.users.head,
            holder: world.holders.head
          });
        }),
        /does not hold the office/
      );
    });

    test("only the open step can be decided", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await decide(tx, {
            round: world.rounds.d1,
            step: world.steps.d1s2,
            by: world.users.head,
            holder: world.holders.headAdmin
          });
        }),
        /only the open step/
      );
    });

    test("a decision cannot be written for another person", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.other, all: true });
          await decide(tx, {
            round: world.rounds.d1,
            step: world.steps.d1s1,
            by: world.users.head,
            holder: world.holders.head
          });
        }),
        /row-level security/i
      );
    });

    test("a decision is append-only: UPDATE and DELETE are refused for the runtime role and by trigger for anyone", async () => {
      // The admin connection is not bound by privileges, so this is the trigger.
      await assertRejected(
        getAdminSql()`UPDATE awcms_ssk_approval_decisions SET reason = 'x'`,
        /append-only/
      );
      await assertRejected(
        getAdminSql()`DELETE FROM awcms_ssk_approval_decisions`,
        /append-only/
      );
      // The runtime role is refused earlier, by privilege.
      await assertRejected(
        withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await tx`UPDATE awcms_ssk_approval_decisions SET reason = 'x'`;
        }),
        /permission denied/i
      );
    });

    test("rounds and agenda events are append-only too", async () => {
      await assertRejected(
        getAdminSql()`UPDATE awcms_ssk_duty_order_rounds SET content_sha256 = ${HASH_2}`,
        /append-only/
      );
      await assertRejected(
        getAdminSql()`DELETE FROM awcms_ssk_duty_order_rounds`,
        /append-only/
      );
      await assertRejected(
        getAdminSql()`UPDATE awcms_ssk_agenda_events SET to_status = 'confirmed'`,
        /append-only/
      );
      await assertRejected(
        getAdminSql()`DELETE FROM awcms_ssk_agenda_events`,
        /append-only/
      );
    });

    test("the identity of a duty order cannot be rewritten", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.creator, all: true });
          await tx`UPDATE awcms_ssk_duty_orders SET tracking_code = 'CONTOH-ZZ' WHERE id = ${world.orders.d1}`;
        }),
        /identity of a duty order/
      );
    });

    test("nothing is deleted by the runtime role", async () => {
      await assertRejected(
        withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.creator, all: true });
          await tx`DELETE FROM awcms_ssk_duty_orders`;
        }),
        /permission denied/i
      );
    });

    const insertDocument = async (
      tx: Bun.TransactionSQL,
      by: string,
      orderId: string,
      roundId: string
    ) => {
      const unit = (await tx`
        SELECT unit_id FROM awcms_ssk_duty_orders WHERE id = ${orderId}
      `) as { unit_id: string }[];
      const numberId = await seedDocumentNumber(tx, {
        tenantId: TENANT_A,
        unitId: unit[0]!.unit_id,
        createdBy: by
      });

      return tx`
        INSERT INTO awcms_ssk_documents
          (tenant_id, duty_order_id, round_id, document_type, number_id, template_id,
           content_snapshot, content_sha256, dated_on, issuance_mode, created_by)
        VALUES (${TENANT_A}, ${orderId}, ${roundId}, 'st', ${numberId}::uuid, ${fixtureTemplateId},
                '{"nomor":"CONTOH/001"}'::jsonb, ${HASH_1}, '2027-02-01', 'paper', ${by})
      `;
    };

    // The approved order that has no document yet is D7 (D6 was issued by the world).
    const issueD7 = (tx: Bun.TransactionSQL, by: string) =>
      insertDocument(tx, by, world.orders.d7, world.rounds.d7);

    test("positive control: an operator who decided nothing issues the document of an approved order", async () => {
      await rolledBack(TENANT_A, async (tx) => {
        await setContext(tx, { actor: world.users.other, all: true });
        await issueD7(tx, world.users.other);
      });
    });

    test("a document is written only for an approved order: an order in review is refused (TST-016-2)", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.other, all: true });
          await insertDocument(
            tx,
            world.users.other,
            world.orders.d1,
            world.rounds.d1
          );
        }),
        /ORDER_NOT_APPROVED/
      );
    });

    test("SOD-04: a decider of the duty order cannot issue its document", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.head, all: true });
          await issueD7(tx, world.users.head);
        }),
        /SOD-04/
      );
    });

    test("an issued document's content cannot change, and only the final approver revokes it", async () => {
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.other, all: true });
          await issueD7(tx, world.users.other);
          await tx`UPDATE awcms_ssk_documents SET content_snapshot = '{"nomor":"X"}'::jsonb WHERE status = 'issued'`;
        }),
        /content of an issued document/
      );

      // The operator who issued it is not the holder of the final office (REQ-028).
      await assertRejected(
        rolledBack(TENANT_A, async (tx) => {
          await setContext(tx, { actor: world.users.other, all: true });
          await issueD7(tx, world.users.other);
          await tx`
            UPDATE awcms_ssk_documents
            SET status = 'revoked', revoke_reason = 'salah ketik tanggal',
                revoked_by = ${world.users.other}, revoked_at = now()
            WHERE status = 'issued' AND duty_order_id = ${world.orders.d7}
          `;
        }),
        /NOT_OFFICE_HOLDER/
      );
    });
  });

  // --- No SECURITY DEFINER, pinned search_path ----------------------------------------

  test("every SSK function is SECURITY INVOKER with a pinned search_path", async () => {
    const rows = (await getAdminSql()`
      SELECT p.proname, p.prosecdef, p.proconfig
      FROM pg_proc p
      WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'awcms\\_ssk\\_%'
    `) as { proname: string; prosecdef: boolean; proconfig: string[] | null }[];

    expect(rows.length).toBeGreaterThanOrEqual(8);

    for (const row of rows) {
      expect(row.prosecdef).toBe(false);
      expect((row.proconfig ?? []).join(",")).toContain("search_path=");
    }
  });

  test("every SSK table has RLS enabled and forced, and the runtime role cannot delete from any", async () => {
    for (const table of SSK_TABLES) {
      const flags = (await getAdminSql()`
        SELECT relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE oid = ${`public.${table}`}::regclass
      `) as { relrowsecurity: boolean; relforcerowsecurity: boolean }[];

      expect(flags[0]).toEqual({
        relrowsecurity: true,
        relforcerowsecurity: true
      });

      const privileges = (await getAdminSql()`
        SELECT has_table_privilege('awcms_app', ${`public.${table}`}, 'DELETE') AS del,
               has_table_privilege('awcms_worker', ${`public.${table}`}, 'SELECT') AS worker
      `) as { del: boolean; worker: boolean }[];

      expect(privileges[0]).toEqual({
        del: DELETABLE_BY_RUNTIME_ROLE.has(table),
        worker: READABLE_BY_WORKER_ROLE.has(table)
      });
    }
  });
});

export type { SskActorContext };
