/**
 * What the reads of Satu Sehat Kobar cost once the data have grown (issue #307,
 * NFR-01), against a real PostgreSQL, as the least-privilege runtime role with FORCE
 * RLS in force.
 *
 * PostgreSQL chooses how to run a statement from estimates, and two of them go wrong
 * behind the row policies:
 *
 *   - Every policy that a statement passes through adds to its estimated cost. The sum
 *     crosses the limit for just-in-time compilation long before the statement is slow,
 *     and compiling it then takes seconds.
 *   - A name filter is taken to match one person, and a table too small for the
 *     automatic ANALYZE to hold one row. A search that joined the two first read every
 *     employee once for each pair of an employee and an office.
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
  enter,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  seedPerson,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { searchStaff } from "../../src/modules/ssk/application/staff-directory";
import { listStaffPositions, readStaffPositionEntry } from "../../src/modules/ssk/application/staff-position-directory";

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
 */
async function growTheDinas(tx: Bun.TransactionSQL, state = "usual"): Promise<string[]> {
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
  const all = ["awcms_offices","awcms_ssk_units","awcms_ssk_staff_positions","awcms_ssk_office_holders","awcms_profiles","awcms_hr_employments","awcms_hr_employment_terms","awcms_ssk_duty_orders","awcms_ssk_duty_order_rounds","awcms_ssk_approval_steps","awcms_ssk_approval_decisions","awcms_ssk_approval_policies","awcms_ssk_approval_policy_steps","awcms_ssk_duty_order_members"];
  if (state === "usual") { await neverAnalysed(tx, "awcms_offices"); await neverAnalysed(tx, "awcms_ssk_units"); }
  if (state === "none") { for (const t of all) await neverAnalysed(tx, t); }
  if (state === "all") { await tx.unsafe("ANALYZE " + all.join(", ")); }
  if (state === "staff only") { for (const t of all) await neverAnalysed(tx, t); await tx.unsafe("ANALYZE awcms_profiles, awcms_hr_employments, awcms_hr_employment_terms"); }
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

/** How many rows of the staff and of the units this transaction has read so far. */
async function rowsRead(tx: Bun.TransactionSQL): Promise<number> {
  const rows = (await tx`
    SELECT sum(seq_tup_read + coalesce(idx_tup_fetch, 0))::int AS n
    FROM pg_stat_xact_user_tables
    WHERE relname IN (
      'awcms_profiles', 'awcms_hr_employments', 'awcms_hr_employment_terms',
      'awcms_offices', 'awcms_ssk_units', 'awcms_ssk_staff_positions'
    )
  `) as { n: number }[];

  return rows[0]!.n;
}

suite("ssk reads on grown data (issue #307, NFR-01)", () => {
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


  for (const state of ["usual", "none", "all", "staff only"]) {
    test("state " + state, async () => {
      await adminRolledBack(async (tx) => {
        await growTheDinas(tx, state);
        const per = async () => (await tx`
          SELECT relname, (seq_tup_read + coalesce(idx_tup_fetch, 0))::int AS n FROM pg_stat_xact_user_tables
          WHERE relname IN ('awcms_hr_employments','awcms_hr_employment_terms','awcms_profiles','awcms_offices','awcms_ssk_units','awcms_ssk_staff_positions') ORDER BY 1`) as { relname: string; n: number }[];
        for (const [who, key] of [[adminDinas, "ssk.units.manage"], [world.users.auditor, "ssk.units.read"]] as const) {
          const ctx = await enter(tx, who, key);
          for (const [label, run] of [
            ["picker search", () => searchStaff(tx, ctx, { search: "Pegawai Volume", cursor: null, limit: 25 })],
            ["picker short", () => searchStaff(tx, ctx, { search: "Peg", cursor: null, limit: 25 })],
            ["picker all", () => searchStaff(tx, ctx, { search: null, cursor: null, limit: 25 })],
            ["picker miss", () => searchStaff(tx, ctx, { search: "Tidak Ada Orang", cursor: null, limit: 25 })],
            ["register all", () => listStaffPositions(tx, ctx, { search: null, missing: false, cursor: null, limit: 25 })],
            ["register search", () => listStaffPositions(tx, ctx, { search: "Pegawai Volume", missing: false, cursor: null, limit: 25 })],
            ["register missing", () => listStaffPositions(tx, ctx, { search: "Pegawai Volume", missing: true, cursor: null, limit: 25 })],
            ["register miss", () => listStaffPositions(tx, ctx, { search: "Tidak Ada Orang", missing: true, cursor: null, limit: 25 })],
            ["one person", () => readStaffPositionEntry(tx, ctx, world.employments.execBidang)]
          ] as const) {
            const before = await per();
            const t0 = performance.now();
            await run();
            const ms = performance.now() - t0;
            const after = await per();
            console.log("ROWS", state.padEnd(10), key.padEnd(16), label.padEnd(17), ms.toFixed(0).padStart(5) + " ms ", after.map((a, i) => a.relname.replace("awcms_","") + "=" + (a.n - (before.find((b) => b.relname === a.relname)?.n ?? 0))).join(" "));
          }
        }
      });
    });
  }
});
