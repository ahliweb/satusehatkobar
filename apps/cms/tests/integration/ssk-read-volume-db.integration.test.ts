/**
 * What the reads of Satu Sehat Kobar cost once the data have grown (issues #307 and #308,
 * NFR-01), against a real PostgreSQL, as the least-privilege runtime role with FORCE
 * RLS in force.
 *
 * PostgreSQL chooses how to run a statement from its estimated cost, and every row policy
 * that the statement passes through adds to it. That goes wrong in two ways:
 *
 *   - The sum crosses the limit for just-in-time compilation long before the statement
 *     is slow, and compiling it then takes seconds.
 *   - The policy of the positions looks for the duty orders of a person, so its cost
 *     grows with the orders, until a good plan for a search of the staff looks no cheaper
 *     than a bad one. The old searches then read every employee once for each pair of an
 *     employee and an office.
 *
 * And an official's requests go through the steps they ever decided, unless the request
 * says which orders it is about (`SskRequestFocus`).
 *
 * The tests look at the setting and count the rows that were read. Neither depends on
 * how busy the machine is. What the reads take in time is measured by `bun run ssk:load`.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test
} from "bun:test";

import {
  getAdminSql,
  getRuntimeSql,
  integrationEnabled,
  resetDatabase,
  setupIntegrationDatabase,
  teardownIntegrationDatabase
} from "./harness";
import {
  endRequest,
  enter,
  readyOrder,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  seedPerson,
  submit,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import {
  decideApprovalStep,
  listApprovalTasks
} from "../../src/modules/ssk/application/approval-tasks";
import {
  getDutyOrder,
  getDutyOrderTimeline
} from "../../src/modules/ssk/application/duty-order-directory";
import {
  enterSskActorContext,
  type SskActorContext,
  type SskRequestFocus
} from "../../src/modules/ssk/application/ssk-actor-context";
import { searchStaff } from "../../src/modules/ssk/application/staff-directory";
import { listStaffPositions } from "../../src/modules/ssk/application/staff-position-directory";

const suite = integrationEnabled ? describe : describe.skip;

const OFFICES = 40;
const PEOPLE = 400;
const ORDERS = 400;

let world: ApprovalWorld;
let adminDinas = "";

/** Runs in one transaction of the superuser that leaves nothing behind. */
async function adminRolledBack(
  fn: (tx: Bun.TransactionSQL) => Promise<void>
): Promise<void> {
  try {
    await getAdminSql().begin(async (tx) => {
      await fn(tx);
      throw new Rollback("rollback");
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  }
}

/** Forgets what PostgreSQL has measured about a table, as if nobody ever analysed it. */
async function neverAnalysed(
  tx: Bun.TransactionSQL,
  table: string
): Promise<void> {
  await tx`SELECT pg_clear_relation_stats('public', ${table})`;
  await tx`
    SELECT pg_clear_attribute_stats('public', ${table}, a.attname, false)
    FROM pg_attribute a
    WHERE a.attrelid = ${table}::regclass AND a.attnum > 0 AND NOT a.attisdropped
  `;
}

/**
 * The dinas grown to forty more units with ten employees each, and four hundred approved
 * duty orders; the state of a server after the first weeks of use. The large tables have
 * been analysed, the small ones never are. From here on the transaction is the runtime
 * role. Returns the employments in the order both lists promise: by name, then by id.
 *
 * The head of the bidang decided a step of each order. For the searches of the staff the
 * orders only count: their number is what makes the policy of the positions look dear.
 */
async function growTheDinas(tx: Bun.TransactionSQL): Promise<string[]> {
  const by = world.users.creatorBidang;

  // The rows are finished ones; the guards of the write path have nothing to judge here.
  await tx`SET LOCAL session_replication_role = replica`;
  await tx`
    WITH office AS (
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, parent_office_id)
      SELECT u.tenant_id, 'vol-' || n, 'Kantor Volume ' || n, u.office_id
      FROM awcms_ssk_units u, generate_series(1, ${OFFICES}::int) n
      WHERE u.id = ${world.units.d0}::uuid
      RETURNING tenant_id, id, parent_office_id, office_code
    )
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    SELECT tenant_id, id, parent_office_id, 'bidang', 'dinas', upper(office_code), ${by}::uuid
    FROM office
  `;
  await tx`
    CREATE TEMP TABLE volume_people ON COMMIT DROP AS
    SELECT n, gen_random_uuid() AS profile_id, gen_random_uuid() AS employment_id,
           'vol-' || (1 + n % ${OFFICES}::int) AS office_code,
           -- Ten people share a name, across the end of the first page of a hundred.
           'Pegawai Volume ' || lpad((CASE WHEN n BETWEEN 96 AND 105 THEN 96 ELSE n END)::text, 3, '0')
             AS name
    FROM generate_series(1, ${PEOPLE}::int) n
  `;
  await tx`
    INSERT INTO awcms_profiles (tenant_id, id, profile_type, display_name)
    SELECT ${TENANT}, profile_id, 'person', name FROM volume_people
  `;
  await tx`
    INSERT INTO awcms_hr_employments (tenant_id, id, profile_id, employee_no, hired_on)
    SELECT ${TENANT}, employment_id, profile_id, (99800000 + n)::text, '2026-01-01'
    FROM volume_people
  `;
  await tx`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    SELECT ${TENANT}, v.employment_id, o.id, 'permanent', 'active', '2026-01-01', 'Pengelola Contoh'
    FROM volume_people v
    JOIN awcms_offices o ON o.tenant_id = ${TENANT} AND o.office_code = v.office_code
  `;
  // The first four people: a position in force, one of a former unit, one that begins
  // later, and one that was voided. Nobody else has one.
  await tx`
    INSERT INTO awcms_ssk_staff_positions
      (tenant_id, employment_id, unit_id, position_title, travel_class, effective_from,
       voided_at, voided_by, created_by)
    SELECT ${TENANT}, v.employment_id,
           CASE WHEN p.former THEN ${world.units.bidang}::uuid ELSE u.id END,
           p.title, 'C', p.since::date,
           CASE WHEN p.voided THEN now() END, CASE WHEN p.voided THEN ${by}::uuid END, ${by}::uuid
    FROM (VALUES (1, 'Jabatan Berlaku', '2026-01-01', false, false),
                 (2, 'Jabatan Unit Lama', '2026-01-01', true, false),
                 (3, 'Jabatan Berikutnya', '2100-01-01', false, false),
                 (4, 'Jabatan Dibatalkan', '2026-01-01', false, true)
         ) AS p (n, title, since, former, voided)
    JOIN volume_people v ON v.n = p.n
    JOIN awcms_offices o ON o.tenant_id = ${TENANT} AND o.office_code = v.office_code
    JOIN awcms_ssk_units u ON u.tenant_id = o.tenant_id AND u.office_id = o.id
  `;
  await tx`
    WITH duty_order AS (
      INSERT INTO awcms_ssk_duty_orders
        (tenant_id, tracking_code, unit_id, title, task_text, basis_text, starts_on, ends_on,
         status, current_round, created_by)
      SELECT ${TENANT}, 'VOL-' || n, ${world.units.bidang}::uuid, 'ST Volume ' || n,
             'Tugas contoh.', 'Dasar contoh.', '2027-01-04', '2027-01-05', 'approved', 1, ${by}::uuid
      FROM generate_series(1, ${ORDERS}::int) n
      RETURNING tenant_id, id, created_by
    ), round AS (
      INSERT INTO awcms_ssk_duty_order_rounds
        (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
      SELECT tenant_id, id, 1, ${world.policies.dinas}::uuid, '{}', repeat('0', 64), created_by
      FROM duty_order
      RETURNING tenant_id, id, duty_order_id, policy_id, content_sha256, created_by
    ), step AS (
      INSERT INTO awcms_ssk_approval_steps
        (tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state, opened_at, created_by)
      SELECT r.tenant_id, r.id, r.duty_order_id, p.step_no, p.role_key, ${world.units.bidang}::uuid,
             'approved', now(), r.created_by
      FROM round r
      JOIN awcms_ssk_approval_policy_steps p ON p.policy_id = r.policy_id
      RETURNING tenant_id, id, round_id, role_key
    )
    INSERT INTO awcms_ssk_approval_decisions
      (tenant_id, round_id, step_id, decided_by, office_holder_id, decision, content_sha256, created_by)
    SELECT s.tenant_id, s.round_id, s.id, h.tenant_user_id, h.id, 'approve', repeat('0', 64),
           h.tenant_user_id
    FROM step s
    JOIN awcms_ssk_office_holders h
      ON h.role_key = s.role_key
     AND h.unit_id IN (${world.units.d0}::uuid, ${world.units.bidang}::uuid)
  `;
  await tx`
    ANALYZE awcms_profiles, awcms_hr_employments, awcms_hr_employment_terms,
            awcms_ssk_duty_orders, awcms_ssk_duty_order_rounds, awcms_ssk_approval_steps,
            awcms_ssk_approval_decisions
  `;
  for (const small of [
    "awcms_offices",
    "awcms_ssk_units",
    "awcms_ssk_office_holders",
    "awcms_ssk_staff_positions"
  ]) {
    await neverAnalysed(tx, small);
  }
  const everybody = (await tx`
    SELECT employment_id AS id FROM volume_people ORDER BY name, employment_id
  `) as { id: string }[];

  await tx`SET LOCAL session_replication_role = origin`;
  await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
  await tx`SET LOCAL ROLE awcms_app`;

  return everybody.map((person) => person.id);
}

/** Every page of a list, one after the other. */
async function allPages<T>(
  read: (
    cursor: string | null
  ) => Promise<
    | { outcome: "ok"; items: T[]; nextCursor: string | null }
    | { outcome: "bad_cursor" }
  >
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | null = null;

  do {
    const page = await read(cursor);

    if (page.outcome !== "ok") {
      throw new Error("a cursor of the list itself was refused");
    }

    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);

  return items;
}

const STAFF_TABLES = [
  "awcms_profiles",
  "awcms_hr_employments",
  "awcms_hr_employment_terms",
  "awcms_offices",
  "awcms_ssk_units",
  "awcms_ssk_staff_positions"
];

const STEP_TABLES = [
  "awcms_ssk_approval_steps",
  "awcms_ssk_approval_decisions"
];

/** How many rows of these tables this transaction has read so far. */
async function rowsRead(
  tx: Bun.TransactionSQL,
  tables: string[]
): Promise<number> {
  const rows = (await tx`
    SELECT coalesce(sum(seq_tup_read + coalesce(idx_tup_fetch, 0)), 0)::int AS n
    FROM pg_stat_xact_user_tables
    WHERE relname IN (SELECT unnest(string_to_array(${tables.join(",")}::text, ',')))
  `) as { n: number }[];

  return rows[0]!.n;
}

suite("ssk reads on grown data (issues #307 and #308, NFR-01)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();
    adminDinas = (
      await seedPerson({
        name: "Admin Contoh 01",
        officeCode: "d0",
        roles: ["ssk_admin_lembaga"],
        employeeNo: "99700031"
      })
    ).userId;
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  test("no statement of an SSK request is compiled, those of its context included, and the connection keeps its own setting", async () => {
    const connection = await getRuntimeSql().reserve();
    const jit = async (sql: Bun.SQL) =>
      (
        (await sql`SELECT current_setting('jit') AS jit`) as { jit: string }[]
      )[0]!.jit;
    const found: Promise<string>[] = [];

    try {
      await connection`SET jit = on`;
      await connection.begin(async (tx) => {
        await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
        // Asks for the setting just before each statement that the context sends.
        const watched = new Proxy(tx, {
          apply(sql, self, call) {
            found.push(jit(tx));

            return Reflect.apply(sql, self, call);
          }
        });

        await enter(watched, world.users.headBidang, "ssk.duty_orders.read");
        expect(await jit(tx)).toBe("off");
      });
      expect(await jit(connection)).toBe("on");
    } finally {
      await connection`RESET jit`;
      connection.release();
    }

    const [first, ...rest] = await Promise.all(found);

    // The first statement is the one that turns it off.
    expect(first).toBe("on");
    expect(rest.length).toBeGreaterThan(10);
    expect(new Set(rest)).toEqual(new Set(["off"]));
  });

  test("REQ-007: the executor picker reads each employee a few times, not once for each office", async () => {
    await adminRolledBack(async (tx) => {
      await growTheDinas(tx);

      const ctx = await enter(tx, adminDinas, "ssk.units.read");
      const before = await rowsRead(tx, STAFF_TABLES);
      const found = await searchStaff(tx, ctx, {
        search: "Pegawai Volume",
        cursor: null,
        limit: 25
      });
      const read = (await rowsRead(tx, STAFF_TABLES)) - before;

      expect(found.outcome === "ok" ? found.items.length : 0).toBe(25);
      expect(read).toBeGreaterThan(0);
      expect(read).toBeLessThan(10 * PEOPLE);
    });
  });

  for (const missing of [false, true]) {
    test(`REQ-078: the list of positions${missing ? ", those not filled in," : ""} reads each employee a few times, not once for each office`, async () => {
      await adminRolledBack(async (tx) => {
        await growTheDinas(tx);

        const ctx = await enter(tx, adminDinas, "ssk.units.manage");
        const before = await rowsRead(tx, STAFF_TABLES);
        const found = await listStaffPositions(tx, ctx, {
          search: "Pegawai Volume",
          missing,
          cursor: null,
          limit: 25
        });
        const read = (await rowsRead(tx, STAFF_TABLES)) - before;

        expect(found.outcome === "ok" ? found.items.length : 0).toBe(25);
        expect(read).toBeGreaterThan(0);
        expect(read).toBeLessThan(10 * PEOPLE);
      });
    });
  }

  test("REQ-013, REQ-017, REQ-021: an order, the queue and a decision read a few steps, not every one the official ever decided", async () => {
    await adminRolledBack(async (tx) => {
      await growTheDinas(tx);

      const by = world.users.creatorBidang;
      const order = await readyOrder(
        tx,
        by,
        world.units.bidang,
        [world.employments.execBidang],
        false
      );

      expect((await submit(tx, by, order.id, order.rowVersion)).outcome).toBe(
        "ok"
      );
      await endRequest(tx);

      /** How many rows one request of the head of the bidang reads, its context included. */
      const readBy = async (
        permissionKey: string,
        about: SskRequestFocus,
        request: (ctx: SskActorContext) => Promise<void>
      ): Promise<number> => {
        const before = await rowsRead(tx, STEP_TABLES);

        await request(
          await enterSskActorContext(tx, {
            tenantId: TENANT,
            tenantUserId: world.users.headBidang,
            permissionKey,
            about
          })
        );

        return (await rowsRead(tx, STEP_TABLES)) - before;
      };
      let task = { id: "", contentSha256: "" };

      const counts = {
        order: await readBy(
          "ssk.duty_orders.read",
          { dutyOrderId: order.id },
          async (ctx) => {
            expect((await getDutyOrder(tx, ctx, order.id))?.id).toBe(order.id);
            expect(
              (await getDutyOrderTimeline(tx, ctx, order.id))?.steps.length
            ).toBeGreaterThan(0);
          }
        ),
        queue: await readBy(
          "ssk.duty_decisions.approve",
          { openSteps: true },
          async (ctx) => {
            const { items } = await listApprovalTasks(tx, ctx, { limit: 25 });

            expect(items.map((item) => item.dutyOrder.id)).toEqual([order.id]);
            task = items[0]!;
          }
        ),
        decision: await readBy(
          "ssk.duty_decisions.approve",
          { approvalStepId: task.id },
          async (ctx) => {
            const { outcome } = await decideApprovalStep(tx, ctx, task.id, {
              decision: "approve",
              reason: null,
              contentSha256: task.contentSha256
            });

            expect(outcome).toBe("ok");
          }
        )
      };

      // The head decided a step of each of the other orders.
      expect(
        Object.entries(counts).filter(([, n]) => n === 0 || n >= ORDERS)
      ).toEqual([]);
    });
  });

  test("REQ-007: the pages of the executor picker hold everybody once, with the unit and the position of today", async () => {
    await adminRolledBack(async (tx) => {
      const everybody = await growTheDinas(tx);
      const ctx = await enter(tx, adminDinas, "ssk.units.read");
      const items = await allPages((cursor) =>
        searchStaff(tx, ctx, { search: "pegawai volume", cursor, limit: 100 })
      );

      expect(items.map((item) => item.employmentId)).toEqual(everybody);
      expect(
        items
          .slice(0, 5)
          .map((item) => [item.name, item.positionTitle, item.unitName])
      ).toEqual([
        ["Pegawai Volume 001", "Jabatan Berlaku", "Kantor Volume 2"],
        ["Pegawai Volume 002", "Pengelola Contoh", "Kantor Volume 3"],
        ["Pegawai Volume 003", "Pengelola Contoh", "Kantor Volume 4"],
        ["Pegawai Volume 004", "Pengelola Contoh", "Kantor Volume 5"],
        ["Pegawai Volume 005", "Pengelola Contoh", "Kantor Volume 6"]
      ]);
    });
  });

  test("REQ-078: the pages of the list of positions hold everybody once, and those not filled in are the ones without a position of today", async () => {
    await adminRolledBack(async (tx) => {
      const everybody = await growTheDinas(tx);
      const ctx = await enter(tx, adminDinas, "ssk.units.manage");
      const pages = (missing: boolean) =>
        allPages((cursor) =>
          listStaffPositions(tx, ctx, {
            search: "pegawai volume",
            missing,
            cursor,
            limit: 100
          })
        );
      const items = await pages(false);

      expect(items.map((item) => item.employmentId)).toEqual(everybody);
      expect(
        items
          .slice(0, 5)
          .map((item) => [
            item.unitName,
            item.current?.positionTitle ?? null,
            item.current?.unitName ?? null,
            item.upcoming?.positionTitle ?? null
          ])
      ).toEqual([
        ["Kantor Volume 2", "Jabatan Berlaku", "Kantor Volume 2", null],
        ["Kantor Volume 3", "Jabatan Unit Lama", "Kantor bidang", null],
        ["Kantor Volume 4", null, null, "Jabatan Berikutnya"],
        ["Kantor Volume 5", null, null, null],
        ["Kantor Volume 6", null, null, null]
      ]);
      expect(await pages(true)).toEqual(items.slice(1));
    });
  });

  test("REQ-007: somebody who reads every institution finds the staff of all of them, anybody else those of their own", async () => {
    const found = async (by: string) => {
      let names: string[] = [];

      await rolledBack(async (tx) => {
        const ctx = await enter(tx, by, "ssk.units.read");
        const result = await searchStaff(tx, ctx, {
          search: "Pelaksana Contoh",
          cursor: null,
          limit: 10
        });

        names =
          result.outcome === "ok" ? result.items.map((item) => item.name) : [];
      });

      return names;
    };

    expect(await found(world.users.auditor)).toEqual([
      "Pelaksana Contoh 01",
      "Pelaksana Contoh 02",
      "Pelaksana Contoh 03",
      "Pelaksana Contoh 04",
      "Pelaksana Contoh 05"
    ]);
    expect(await found(world.users.creatorPkm)).toEqual([
      "Pelaksana Contoh 02",
      "Pelaksana Contoh 03",
      "Pelaksana Contoh 04"
    ]);
  });
});
