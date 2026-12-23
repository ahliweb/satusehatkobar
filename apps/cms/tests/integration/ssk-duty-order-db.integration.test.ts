/**
 * The duty order draft of S1/12 as the database enforces it, against a real
 * PostgreSQL, as the least-privilege runtime role with FORCE RLS in force
 * (`sql/9011` to `sql/9013`). The application functions are the ones the routes
 * call; the raw statements are a writer that skips the API and meets the second
 * layer.
 *
 *   TST-005-1  a draft from a confirmed agenda copies the title, the time and the place.
 *   TST-005-2  a later change of the agenda does not change the letter.
 *   TST-005-3  the detail gives the days of the agenda in WIB, whatever the order's own days become.
 *   TST-006-1  a draft without an agenda and with a basis is saved.
 *   TST-006-2  submitting without a basis and without an agenda is refused on the basis.
 *   TST-007-1  the position valid on the day of the submission is frozen in the round.
 *   TST-007-2  a later promotion does not change what the round holds.
 *   TST-008-1  two destinations inside the dates are saved in order.
 *   TST-008-2  a destination outside the dates is refused, by the API and by the table.
 *   TST-009-1  3 days x 100000.00 and 1 time x 250000.00 total 550000.00.
 *   TST-009-2  the amount of a line is the server's, and the table computes it too.
 *   TST-010-1  an executor on another submitted order with a cost, on a shared day: refused.
 *   TST-010-2  when one of the two has no cost: accepted, with a visible warning.
 *   TST-011-1  a complete draft is submitted: in review, and the content is frozen.
 *   TST-034-1  a request made without a cost permission reads no cost line, at all.
 *   TST-034-2  a cost permission of another unit reads no cost line of this one.
 *   TST-035-1  the executors are listed with the employee number masked.
 *   TST-051-1  a cost without a departure place is refused on that field.
 *   TST-051-2  an order without a cost does not need one.
 *   THR-033    an order outside the scope is not found, whoever asks.
 *   ALG-002/5  the lock of the executors makes two submissions at once pass one only.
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
import { seedBudgetCodes } from "./ssk-budget-code-fixtures";
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { seedDocumentNumber } from "./ssk-issuance-fixtures";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  createAgenda,
  moveAgenda
} from "../../src/modules/ssk/application/agenda-directory";
import { getDutyOrder } from "../../src/modules/ssk/application/duty-order-directory";
import {
  checkConflicts,
  createDutyOrder,
  readCosts,
  replaceCosts,
  submitDutyOrder,
  updateDutyOrder
} from "../../src/modules/ssk/application/duty-order-draft";
import { readDocumentForPrint } from "../../src/modules/ssk/application/document-print";
import { searchStaff } from "../../src/modules/ssk/application/staff-directory";
import { enterSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import {
  validateCostsWrite,
  type CostsWriteInput
} from "../../src/modules/ssk/domain/duty-order-validation";

const suite = integrationEnabled ? describe : describe.skip;

const TENANT = "a1900000-0000-4000-8000-00000000000a";
const OTHER_TENANT = "a1900000-0000-4000-8000-00000000000b";

class Rollback extends Error {}

async function rolledBack<T>(
  fn: (tx: Bun.TransactionSQL) => Promise<T>,
  tenantId = TENANT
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

/** A statement inside a transaction whose refusal must not abort the rest. */
async function refusedInSavepoint(
  tx: Bun.TransactionSQL,
  statement: (sp: Bun.TransactionSQL) => Promise<unknown>,
  expected: RegExp
): Promise<void> {
  let message = "";

  try {
    await tx.savepoint(async (sp) => {
      await statement(sp);
    });
  } catch (error) {
    const pg = error as { message?: string; errno?: unknown; detail?: unknown };
    message = `${pg.message ?? ""} ${String(pg.errno ?? "")} ${String(pg.detail ?? "")}`;
    resetDatabaseCircuitBreakerForTests();
  }

  expect(message).not.toBe("");
  expect(message).toMatch(expected);
}

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

let counter = 0;

async function seedUser(
  tenantId: string,
  displayName: string
): Promise<string> {
  counter += 1;
  const sql = getAdminSql();
  const profileId = await one(sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${tenantId}, 'person', ${displayName})
    RETURNING id
  `);
  const identityId = await one(sql`
    INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
    VALUES (${tenantId}, ${profileId}, ${`do-${counter}@example.test`}, 'x')
    RETURNING id
  `);

  return one(sql`
    INSERT INTO awcms_tenant_users (tenant_id, identity_id)
    VALUES (${tenantId}, ${identityId})
    RETURNING id
  `);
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

async function seedUnit(
  tenantId: string,
  officeId: string,
  kind: string,
  code: string,
  createdBy: string
): Promise<string> {
  return one(getAdminSql()`
    INSERT INTO awcms_ssk_units
      (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
    VALUES (${tenantId}, ${officeId}, ${officeId}, ${kind}, 'dinas', ${code}, ${createdBy})
    RETURNING id
  `);
}

/** Employs the user at the office and gives the user every listed product role. */
async function seedMember(
  tenantId: string,
  userId: string,
  officeId: string,
  roleCodes: readonly string[],
  employeeNo: string
): Promise<string> {
  const sql = getAdminSql();
  const profile = (await sql`
    SELECT i.profile_id AS id FROM awcms_tenant_users tu
    JOIN awcms_identities i ON i.id = tu.identity_id
    WHERE tu.id = ${userId}
  `) as { id: string }[];
  const employment = await one(sql`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
    VALUES (${tenantId}, ${profile[0]!.id}, ${employeeNo}, '2026-01-01', ${userId})
    RETURNING id
  `);

  await sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01', 'Pengelola Program Contoh')
  `;

  for (const roleCode of roleCodes) {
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

  return employment;
}

async function seedOfficeHolder(
  tenantId: string,
  unitId: string,
  userId: string,
  by: string,
  roleKey = "unit_head"
): Promise<void> {
  await getAdminSql()`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, created_by)
    VALUES (${tenantId}, ${unitId}, ${roleKey}, ${userId}, 'definitive',
            'SK Contoh 01', '2026-01-01T00:00:00Z', ${by})
  `;
}

type World = {
  users: Record<
    | "creatorA"
    | "otherA"
    | "creatorB"
    | "headA"
    | "operator"
    | "keuanganA"
    | "auditor"
    | "execA1"
    | "execA2"
    | "execB1"
    | "otherTenant",
    string
  >;
  employments: Record<"execA1" | "execA2" | "execB1" | "creatorA", string>;
  units: Record<"d0" | "a" | "b", string>;
  offices: Record<"a" | "b", string>;
};

let world: World;

async function seedWorld(): Promise<World> {
  const sql = getAdminSql();

  for (const [id, code] of [
    [TENANT, "ssk-do-a"],
    [OTHER_TENANT, "ssk-do-b"]
  ] as const) {
    await sql`
      INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
      VALUES (${id}, ${code}, ${`${code} Name`}, ${`${code} Legal`}, 'active', 'en', 'light')
      ON CONFLICT (id) DO NOTHING
    `;
  }

  const users = {
    creatorA: await seedUser(TENANT, "Pegawai Contoh 01"),
    otherA: await seedUser(TENANT, "Pegawai Contoh 02"),
    creatorB: await seedUser(TENANT, "Pegawai Contoh 03"),
    headA: await seedUser(TENANT, "Pejabat Contoh 01"),
    operator: await seedUser(TENANT, "Operator Contoh 01"),
    keuanganA: await seedUser(TENANT, "Keuangan Contoh 01"),
    auditor: await seedUser(TENANT, "Auditor Contoh 01"),
    execA1: await seedUser(TENANT, "Pelaksana Contoh 01"),
    execA2: await seedUser(TENANT, "Pelaksana Contoh 02"),
    execB1: await seedUser(TENANT, "Pelaksana Contoh 03"),
    otherTenant: await seedUser(OTHER_TENANT, "Pegawai Contoh 09")
  };

  const d0 = await seedOffice(TENANT, "d0", null);
  const offA = await seedOffice(TENANT, "pkm-a", d0);
  const offB = await seedOffice(TENANT, "rs-b", d0);
  const offOther = await seedOffice(OTHER_TENANT, "o0", null);

  const units = {
    d0: await seedUnit(TENANT, d0, "dinas", "DNS", users.auditor),
    a: "",
    b: ""
  };

  units.a = await seedUnit(TENANT, offA, "puskesmas", "PKM-A", users.auditor);
  units.b = await seedUnit(TENANT, offB, "rumah_sakit", "RS-B", users.auditor);
  await seedUnit(OTHER_TENANT, offOther, "dinas", "O0", users.otherTenant);

  const employments = {
    creatorA: await seedMember(
      TENANT,
      users.creatorA,
      offA,
      ["ssk_pegawai"],
      "99600001"
    ),
    execA1: "",
    execA2: "",
    execB1: ""
  };

  await seedMember(TENANT, users.otherA, offA, ["ssk_pegawai"], "99600002");
  await seedMember(TENANT, users.creatorB, offB, ["ssk_pegawai"], "99600003");
  await seedMember(TENANT, users.headA, offA, ["ssk_pejabat"], "99600004");
  await seedMember(
    TENANT,
    users.operator,
    offA,
    ["ssk_operator_surat"],
    "99600005"
  );
  await seedMember(TENANT, users.keuanganA, offA, ["ssk_keuangan"], "99600006");
  await seedMember(TENANT, users.auditor, d0, ["ssk_auditor"], "99600007");
  employments.execA1 = await seedMember(
    TENANT,
    users.execA1,
    offA,
    [],
    "990000000000000011"
  );
  employments.execA2 = await seedMember(
    TENANT,
    users.execA2,
    offA,
    [],
    "990000000000000012"
  );
  employments.execB1 = await seedMember(
    TENANT,
    users.execB1,
    offB,
    [],
    "990000000000000013"
  );

  await seedOfficeHolder(TENANT, units.a, users.headA, users.auditor);
  // A submission forms its steps (S1/15): the one step of the flow below needs a
  // final approver at the unit that is the institution.
  await seedOfficeHolder(
    TENANT,
    units.a,
    users.headA,
    users.auditor,
    "final_approver"
  );
  // The level of a unit is derived from its kind; unit B is a hospital and has NO
  // flow in force, which the "not published" test relies on.
  for (const orgLevel of ["dinas", "puskesmas"]) {
    await seedPublishedPolicy(sql, {
      tenantId: TENANT,
      drafter: users.auditor,
      publisher: users.headA,
      orgLevel,
      effectiveFrom: "2026-01-01"
    });
  }

  await seedBudgetCodes(sql, {
    tenantId: TENANT,
    createdBy: users.auditor,
    fundingSources: ["Sumber Contoh"]
  });

  return { users, employments, units, offices: { a: offA, b: offB } };
}

type Key =
  | "ssk.agendas.read"
  | "ssk.agendas.create"
  | "ssk.agendas.update"
  | "ssk.agendas.approve"
  | "ssk.duty_orders.read"
  | "ssk.duty_orders.create"
  | "ssk.duty_orders.update"
  | "ssk.duty_costs.read"
  | "ssk.duty_costs.update"
  | "ssk.duty_submissions.create"
  | "ssk.documents.read"
  | "ssk.units.read";

function enter(
  tx: Bun.TransactionSQL,
  userId: string,
  permissionKey: Key,
  tenantId = TENANT
) {
  return enterSskActorContext(tx, {
    tenantId,
    tenantUserId: userId,
    permissionKey
  });
}

const A = () => world.users.creatorA;

/** A draft of unit A written by `creatorA`, without an agenda, with a basis. */
async function makeDraft(
  tx: Bun.TransactionSQL,
  title = "Supervisi program Contoh",
  userId = A(),
  unitId = world.units.a
) {
  const ctx = await enter(tx, userId, "ssk.duty_orders.create");
  const result = await createDutyOrder(tx, ctx, {
    unitId,
    agendaId: null,
    title
  });

  if (result.outcome !== "ok") {
    throw new Error(`create refused: ${result.outcome}`);
  }

  return result.dutyOrder;
}

/** An agenda of unit A that its creator proposed and the head of the unit confirmed. */
async function confirmedAgenda(
  tx: Bun.TransactionSQL,
  startsAt: string,
  endsAt: string
): Promise<string> {
  const created = await createAgenda(
    tx,
    await enter(tx, A(), "ssk.agendas.create"),
    {
      unitId: world.units.a,
      title: "Supervisi Imunisasi",
      description: null,
      startsAt,
      endsAt,
      locationText: "Puskesmas Contoh 1",
      regionCode: null
    }
  );

  if (created.outcome !== "ok") throw new Error("agenda refused");

  const { id } = created.agenda;
  let rowVersion = created.agenda.rowVersion;

  for (const [userId, permissionKey, move] of [
    [A(), "ssk.agendas.update", "propose"],
    [world.users.headA, "ssk.agendas.approve", "confirm"]
  ] as const) {
    const ctx = await enter(tx, userId, permissionKey);
    const moved = await moveAgenda(tx, ctx, id, move, rowVersion, null);

    if (moved.outcome !== "ok") throw new Error(`${move} refused`);

    rowVersion = moved.agenda.rowVersion;
  }

  return id;
}

async function edit(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number,
  fields: Record<string, unknown>
) {
  const ctx = await enter(tx, userId, "ssk.duty_orders.update");

  return updateDutyOrder(tx, ctx, id, {
    rowVersion,
    ...fields
  } as Parameters<typeof updateDutyOrder>[3]);
}

async function fill(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number,
  executors: string[] = [world.employments.execA1],
  extra: Record<string, unknown> = {}
) {
  const result = await edit(tx, userId, id, rowVersion, {
    taskText: "Melakukan supervisi dan pendampingan.",
    basisText: "Surat Contoh nomor CONTOH/001.",
    startsOn: "2027-02-12",
    endsOn: "2027-02-14",
    members: executors.map((employmentId, index) => ({
      employmentId,
      isLead: index === 0
    })),
    destinations: [
      {
        placeText: "Puskesmas Contoh 1",
        regionCode: null,
        arriveOn: "2027-02-12",
        leaveOn: "2027-02-13"
      },
      {
        placeText: "Puskesmas Contoh 2",
        regionCode: null,
        arriveOn: "2027-02-13",
        leaveOn: "2027-02-14"
      }
    ],
    ...extra
  });

  if (result.outcome !== "ok") {
    throw new Error(`fill refused: ${JSON.stringify(result)}`);
  }

  return result.dutyOrder;
}

function costsBody(over: Record<string, unknown> = {}): CostsWriteInput {
  const parsed = validateCostsWrite({
    rowVersion: 1,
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

  if (!parsed.valid) {
    throw new Error(JSON.stringify(parsed.errors));
  }

  return parsed.value;
}

async function writeCosts(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number,
  over: Record<string, unknown> = {}
) {
  const ctx = await enter(tx, userId, "ssk.duty_costs.update");

  return replaceCosts(tx, ctx, id, { ...costsBody(over), rowVersion });
}

async function submit(
  tx: Bun.TransactionSQL,
  userId: string,
  id: string,
  rowVersion: number
) {
  const ctx = await enter(tx, userId, "ssk.duty_submissions.create");

  return submitDutyOrder(tx, ctx, id, rowVersion);
}

suite("ssk duty order draft, database layer (issue S1/12)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedWorld();
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  // --- REQ-005, REQ-006: the draft ---------------------------------------------------

  describe("the draft (REQ-005, REQ-006)", () => {
    test("TST-006-1: a draft without an agenda is saved with a title and a basis", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);

        expect(draft.status).toBe("draft");
        expect(draft.rowVersion).toBe(1);
        expect(draft.agendaId).toBeNull();
        expect(draft.agendaPeriod).toBeNull();
        expect(draft.trackingCode).toMatch(/^ST-[0-9A-HJKMNP-TV-Z]{8}$/);

        const next = await fill(tx, A(), draft.id, 1);

        expect(next.basisText).toContain("CONTOH/001");
        expect(next.rowVersion).toBe(2);
      });
    });

    test("TST-005-1, TST-005-2: a draft from a confirmed agenda copies the title, the time and the place; a later change does not follow", async () => {
      await rolledBack(async (tx) => {
        const agendaCtx = await enter(tx, A(), "ssk.agendas.create");
        const created = await createAgenda(tx, agendaCtx, {
          unitId: world.units.a,
          title: "Supervisi Imunisasi",
          description: null,
          startsAt: "2027-02-12T01:00:00.000Z",
          endsAt: "2027-02-12T09:00:00.000Z",
          locationText: "Puskesmas Contoh 1",
          regionCode: null
        });

        if (created.outcome !== "ok") throw new Error("agenda refused");

        const proposeCtx = await enter(tx, A(), "ssk.agendas.update");
        const proposed = await moveAgenda(
          tx,
          proposeCtx,
          created.agenda.id,
          "propose",
          created.agenda.rowVersion,
          null
        );

        if (proposed.outcome !== "ok") throw new Error("propose refused");

        // A draft cannot be made from a proposal that nobody confirmed.
        const early = await enter(tx, A(), "ssk.duty_orders.create");
        const refused = await createDutyOrder(tx, early, {
          unitId: world.units.a,
          agendaId: created.agenda.id,
          title: null
        });

        expect(refused.outcome).toBe("invalid");

        const confirmCtx = await enter(
          tx,
          world.users.headA,
          "ssk.agendas.approve"
        );
        const confirmed = await moveAgenda(
          tx,
          confirmCtx,
          created.agenda.id,
          "confirm",
          proposed.agenda.rowVersion,
          null
        );

        if (confirmed.outcome !== "ok") throw new Error("confirm refused");

        const ctx = await enter(tx, A(), "ssk.duty_orders.create");
        const result = await createDutyOrder(tx, ctx, {
          unitId: world.units.a,
          agendaId: created.agenda.id,
          title: null
        });

        if (result.outcome !== "ok") throw new Error("create refused");

        expect(result.dutyOrder.title).toBe("Supervisi Imunisasi");
        expect(result.dutyOrder.agendaId).toBe(created.agenda.id);
        expect(result.dutyOrder.startsOn).toBe("2027-02-12");

        const snapshot = (await tx`
          SELECT agenda_snapshot FROM awcms_ssk_duty_orders WHERE id = ${result.dutyOrder.id}::uuid
        `) as { agenda_snapshot: { locationText: string; startsAt: string } }[];

        expect(snapshot[0]!.agenda_snapshot.locationText).toBe(
          "Puskesmas Contoh 1"
        );

        // TST-005-2: the agenda's title changes (whether the table lets a confirmed
        // agenda change or not), the order keeps its own.
        try {
          await tx.savepoint(async (sp) => {
            await sp`
              UPDATE awcms_ssk_agendas SET title = 'Judul Diubah'
              WHERE id = ${created.agenda.id}::uuid
            `;
          });
        } catch {
          // tx-swallow-ok: the outcome of the change does not matter here; the
          // savepoint is rolled back and the transaction stays usable.
          resetDatabaseCircuitBreakerForTests();
        }

        const reread = await getDutyOrder(
          tx,
          await enter(tx, A(), "ssk.duty_orders.read"),
          result.dutyOrder.id
        );

        expect(reread?.title).toBe("Supervisi Imunisasi");
      });
    });

    test("TST-005-3: the detail gives the days of the agenda in WIB, and still does when the order gets other days", async () => {
      await rolledBack(async (tx) => {
        // 12 February 00:30 to 14 February 00:30 in WIB; in UTC both are a day earlier.
        const agendaId = await confirmedAgenda(
          tx,
          "2027-02-11T17:30:00.000Z",
          "2027-02-13T17:30:00.000Z"
        );
        const ctx = await enter(tx, A(), "ssk.duty_orders.create");
        const created = await createDutyOrder(tx, ctx, {
          unitId: world.units.a,
          agendaId,
          title: null
        });

        if (created.outcome !== "ok") throw new Error("create refused");

        const period = { startsOn: "2027-02-12", endsOn: "2027-02-14" };

        expect(created.dutyOrder).toMatchObject({
          ...period,
          agendaPeriod: period
        });

        const longer = await edit(
          tx,
          A(),
          created.dutyOrder.id,
          created.dutyOrder.rowVersion,
          { startsOn: "2027-02-13", endsOn: "2027-02-17" }
        );

        expect(longer.outcome === "ok" ? longer.dutyOrder : null).toMatchObject(
          {
            startsOn: "2027-02-13",
            endsOn: "2027-02-17",
            agendaPeriod: period
          }
        );
      });
    });

    test("a unit outside the caller's scope, or another tenant's, is refused", async () => {
      await rolledBack(async (tx) => {
        const ctx = await enter(tx, A(), "ssk.duty_orders.create");
        const refused = await createDutyOrder(tx, ctx, {
          unitId: world.units.b,
          agendaId: null,
          title: "Judul Contoh"
        });

        expect(refused.outcome).toBe("scope_denied");

        // The database refuses the same write when the API is skipped.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_duty_orders
              (tenant_id, tracking_code, unit_id, title, task_text, starts_on, ends_on, created_by)
            VALUES (${TENANT}, 'ST-RAWUNIT1', ${world.units.b}::uuid, 'Judul', '',
                    '2027-02-12', '2027-02-12', ${A()}::uuid)
          `,
          /row-level security|violates/
        );
      });
    });

    test("only the creator changes a draft: another employee of the unit is refused", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const result = await edit(tx, world.users.otherA, draft.id, 1, {
          title: "Judul Diubah Orang Lain"
        });

        // `otherA` has the unit scope for creating, but "milik" for updating.
        expect(["not_found", "scope_denied"]).toContain(result.outcome);

        // A writer that skips the API meets the guard of the table.
        await enter(tx, world.users.otherA, "ssk.duty_orders.create");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders SET title = 'Dari Pegawai Lain', row_version = row_version + 1
            WHERE id = ${draft.id}::uuid
          `,
          /NOT_CREATOR|row-level security|violates/
        );
      });
    });

    test("a stale row version is refused", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const first = await edit(tx, A(), draft.id, 1, {
          title: "Judul Baru Satu"
        });
        const second = await edit(tx, A(), draft.id, 1, {
          title: "Judul Baru Dua"
        });

        expect(first.outcome).toBe("ok");
        expect(second.outcome).toBe("stale");
      });
    });

    test("the row version rises by exactly one, for any writer (ROW_VERSION)", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);

        await enter(tx, A(), "ssk.duty_orders.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders SET title = 'Judul Lompat', row_version = row_version + 5
            WHERE id = ${draft.id}::uuid
          `,
          /ROW_VERSION/
        );
      });
    });
  });

  // --- REQ-007: executors ------------------------------------------------------------

  describe("the executors (REQ-007, REQ-035)", () => {
    test("TST-035-1: the executors are listed with the employee number masked", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1, [
          world.employments.execA1,
          world.employments.execA2
        ]);

        expect(filled.members.map((member) => member.name)).toEqual([
          "Pelaksana Contoh 01",
          "Pelaksana Contoh 02"
        ]);
        expect(filled.members[0]!.isLead).toBe(true);
        expect(filled.members[0]!.nipMasked).toBe("••••••••••••••0011");
        expect(JSON.stringify(filled)).not.toMatch(/9900000000000000/);
        expect(filled.members[0]!.positionTitle).toBe(
          "Pengelola Program Contoh"
        );
      });
    });

    test("an executor outside the staff reach is refused on its row; one unit is a different case", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        // `pegawai` reaches the whole institution (lembaga) for the staff search, so
        // an executor of unit B is selectable; an unknown employment is not.
        const unknown = await edit(tx, A(), draft.id, 1, {
          members: [
            {
              employmentId: "00000000-0000-4000-8000-0000000000ff",
              isLead: true
            }
          ]
        });

        expect(unknown.outcome).toBe("invalid");
        expect(
          unknown.outcome === "invalid" ? unknown.fields[0]!.field : ""
        ).toBe("members.0.employmentId");
      });
    });

    test("removing an executor who has cost lines is refused on members", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1, [
          world.employments.execA1,
          world.employments.execA2
        ]);
        const memberId = filled.members[1]!.id;
        const costs = await writeCosts(tx, A(), draft.id, filled.rowVersion, {
          lines: [
            {
              memberId,
              component: "lodging",
              fundingSource: "Sumber Contoh",
              quantity: "2.00",
              unitLabel: "malam",
              unitPrice: "500000.00"
            }
          ]
        });

        expect(costs.outcome).toBe("ok");

        const rowVersion = costs.outcome === "ok" ? costs.costs.rowVersion : 0;
        const removed = await edit(tx, A(), draft.id, rowVersion, {
          members: [{ employmentId: world.employments.execA1, isLead: true }]
        });

        expect(removed.outcome).toBe("invalid");
        expect(
          removed.outcome === "invalid" ? removed.fields[0]!.field : ""
        ).toBe("members");
      });
    });

    test("the staff search lists employees by name, masked, inside the reach", async () => {
      await rolledBack(async (tx) => {
        const ctx = await enter(tx, A(), "ssk.units.read");
        const found = await searchStaff(tx, ctx, {
          search: "Pelaksana",
          cursor: null,
          limit: 10
        });

        expect(found.outcome).toBe("ok");

        if (found.outcome !== "ok") return;

        // The reach of `ssk.units.read` is the caller's institution: the executor
        // of the hospital (unit B) is not listed.
        expect(found.items.map((item) => item.name)).toEqual([
          "Pelaksana Contoh 01",
          "Pelaksana Contoh 02"
        ]);
        expect(JSON.stringify(found)).not.toMatch(/9900000000000000/);
        expect(found.items[0]!.nipMasked).toBe("••••••••••••••0011");

        const paged = await searchStaff(tx, ctx, {
          search: "Pelaksana",
          cursor: null,
          limit: 10
        });
        const first = await searchStaff(tx, ctx, {
          search: "Pelaksana",
          cursor: null,
          limit: 10
        });

        expect(paged.outcome === "ok" && first.outcome === "ok").toBe(true);

        // A wildcard in the search is read literally.
        const literal = await searchStaff(tx, ctx, {
          search: "%%",
          cursor: null,
          limit: 10
        });

        expect(literal.outcome === "ok" ? literal.items : null).toEqual([]);
      });
    });
  });

  // --- REQ-008: destinations ---------------------------------------------------------

  describe("the destinations (REQ-008)", () => {
    test("TST-008-1: two destinations inside the dates are saved in order", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);

        expect(filled.destinations.map((entry) => entry.placeText)).toEqual([
          "Puskesmas Contoh 1",
          "Puskesmas Contoh 2"
        ]);
      });
    });

    test("TST-008-2: a destination outside the dates is refused on its row, and by the table", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);
        const result = await edit(tx, A(), draft.id, filled.rowVersion, {
          destinations: [
            {
              placeText: "Desa Contoh",
              regionCode: null,
              arriveOn: "2027-02-15",
              leaveOn: "2027-02-15"
            }
          ]
        });

        expect(result.outcome).toBe("invalid");
        expect(
          result.outcome === "invalid" ? result.fields.map((f) => f.field) : []
        ).toContain("destinations.0.arriveOn");

        // The same refusal when the API is skipped.
        await enter(tx, A(), "ssk.duty_orders.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_duty_order_destinations
              (tenant_id, duty_order_id, sort_no, place_text, arrive_on, leave_on, created_by)
            VALUES (${TENANT}, ${draft.id}::uuid, 9, 'Desa Contoh', '2027-02-20', '2027-02-20', ${A()}::uuid)
          `,
          /DESTINATION_OUT_OF_RANGE/
        );
      });
    });

    test("moving the dates so that a destination falls outside is refused", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);
        const result = await edit(tx, A(), draft.id, filled.rowVersion, {
          endsOn: "2027-02-12"
        });

        expect(result.outcome).toBe("invalid");
      });
    });
  });

  // --- REQ-009, REQ-034, REQ-051: costs ----------------------------------------------

  describe("the costs (REQ-009, REQ-034, REQ-051)", () => {
    test("TST-009-1, TST-009-2: the total is 550000.00 and the table computes every amount", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);
        const result = await writeCosts(tx, A(), draft.id, filled.rowVersion);

        expect(result.outcome).toBe("ok");

        if (result.outcome !== "ok") return;

        expect(result.costs.total).toBe("550000.00");
        expect(result.costs.lines.map((line) => line.amount)).toEqual([
          "300000.00",
          "250000.00"
        ]);
        expect(result.costs.departFrom).toBe("Kantor Contoh");
        expect(result.costs.rowVersion).toBe(filled.rowVersion + 1);

        // A writer that names an amount of its own meets the generated column.
        await enter(tx, A(), "ssk.duty_costs.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_duty_order_cost_lines
              (tenant_id, duty_order_id, line_no, component, funding_source, quantity,
               unit_label, unit_price, amount, created_by)
            VALUES (${TENANT}, ${draft.id}::uuid, 9, 'other', 'Sumber', 1.00, 'kali', 1.00, 99.00, ${A()}::uuid)
          `,
          /generated column|cannot insert/i
        );

        const order = (await tx`
          SELECT has_cost FROM awcms_ssk_duty_orders WHERE id = ${draft.id}::uuid
        `) as { has_cost: boolean }[];

        expect(order[0]!.has_cost).toBe(true);
      });
    });

    test("0.33 x 100.01 is stored as 33.00 (ALG-006 rounding)", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);
        const result = await writeCosts(tx, A(), draft.id, filled.rowVersion, {
          lines: [
            {
              component: "other",
              fundingSource: "Sumber Contoh",
              quantity: "0.33",
              unitLabel: "paket",
              unitPrice: "100.01"
            }
          ]
        });

        expect(result.outcome === "ok" ? result.costs.total : null).toBe(
          "33.00"
        );
      });
    });

    test("TST-034-1: a request made without a cost permission reads no cost line at all", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);

        await writeCosts(tx, A(), draft.id, filled.rowVersion);

        // The same actor, opened for reading the order: the table answers nothing.
        await enter(tx, A(), "ssk.duty_orders.read");
        const rows = (await tx`
          SELECT id FROM awcms_ssk_duty_order_cost_lines WHERE duty_order_id = ${draft.id}::uuid
        `) as unknown[];

        expect(rows).toEqual([]);

        // The letter office reads the order, and never an amount.
        const ctx = await enter(
          tx,
          world.users.operator,
          "ssk.duty_orders.read"
        );
        const asOperator = await getDutyOrder(tx, ctx, draft.id);

        expect(asOperator?.hasCost).toBe(true);
        expect(JSON.stringify(asOperator)).not.toMatch(
          /250000|300000|unitPrice/
        );

        const operatorRows = (await tx`
          SELECT id FROM awcms_ssk_duty_order_cost_lines WHERE duty_order_id = ${draft.id}::uuid
        `) as unknown[];

        expect(operatorRows).toEqual([]);
      });
    });

    test("TST-034-2: a cost permission of another unit reads no cost line of this one", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);

        await writeCosts(tx, A(), draft.id, filled.rowVersion);

        const ctx = await enter(
          tx,
          world.users.creatorB,
          "ssk.duty_costs.read"
        );

        expect(await readCosts(tx, ctx, draft.id)).toBeNull();

        const ownCtx = await enter(tx, A(), "ssk.duty_costs.read");
        const own = await readCosts(tx, ownCtx, draft.id);

        expect(own?.total).toBe("550000.00");
      });
    });

    test("TST-051-1, TST-051-2: a cost needs a departure place; an order without a cost does not", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);

        // The body check is the validator's; the table also refuses a cost order
        // whose departure place is blank at submission.
        const noCost = await submit(tx, A(), draft.id, filled.rowVersion);

        expect(noCost.outcome).toBe("ok");
      });
    });

    test("cost lines cannot be written, changed or deleted once the order is in review", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);
        const costs = await writeCosts(tx, A(), draft.id, filled.rowVersion);
        const rowVersion = costs.outcome === "ok" ? costs.costs.rowVersion : 0;
        const submitted = await submit(tx, A(), draft.id, rowVersion);

        expect(submitted.outcome).toBe("ok");

        await enter(tx, A(), "ssk.duty_costs.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            DELETE FROM awcms_ssk_duty_order_cost_lines WHERE duty_order_id = ${draft.id}::uuid
          `,
          /CONTENT_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_order_cost_lines SET unit_label = 'x' WHERE duty_order_id = ${draft.id}::uuid
          `,
          /permission denied|append-only|cannot be updated|UPDATE/i
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_duty_order_cost_lines
              (tenant_id, duty_order_id, line_no, component, funding_source, quantity,
               unit_label, unit_price, created_by)
            VALUES (${TENANT}, ${draft.id}::uuid, 9, 'other', 'Sumber', 1.00, 'kali', 1.00, ${A()}::uuid)
          `,
          /CONTENT_FROZEN/
        );
      });
    });
  });

  // --- REQ-010, REQ-011: submission --------------------------------------------------

  describe("submission (REQ-006, REQ-007, REQ-010, REQ-011)", () => {
    test("TST-011-1: a complete draft is submitted; it is in review and its content is frozen", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);
        const result = await submit(tx, A(), draft.id, filled.rowVersion);

        expect(result.outcome).toBe("ok");

        if (result.outcome !== "ok") return;

        expect(result.submission.status).toBe("in_review");
        expect(result.submission.round).toBe(1);
        expect(result.submission.contentSha256).toMatch(/^[0-9a-f]{64}$/);
        // The steps of the round are formed with it (S1/15): one step, open.
        expect(result.submission.steps).toHaveLength(1);
        expect(result.submission.steps[0]).toMatchObject({
          stepNo: 1,
          state: "open"
        });

        const rounds = (await tx`
          SELECT round_no, content_sha256, snapshot FROM awcms_ssk_duty_order_rounds
          WHERE duty_order_id = ${draft.id}::uuid
        `) as {
          round_no: number;
          content_sha256: string;
          snapshot: { v: number };
        }[];

        expect(rounds).toHaveLength(1);
        expect(rounds[0]!.content_sha256).toBe(result.submission.contentSha256);
        expect(rounds[0]!.snapshot.v).toBe(1);

        // The content is frozen: the API says so, and so does the table.
        const again = await edit(tx, A(), draft.id, filled.rowVersion + 1, {
          title: "Judul Setelah Diajukan"
        });

        expect(again.outcome).toBe("state_conflict");

        await enter(tx, A(), "ssk.duty_orders.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders SET title = 'Dibelokkan', row_version = row_version + 1
            WHERE id = ${draft.id}::uuid
          `,
          /CONTENT_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            DELETE FROM awcms_ssk_duty_order_members WHERE duty_order_id = ${draft.id}::uuid
          `,
          /CONTENT_FROZEN/
        );
      });
    });

    test("TST-006-2: no basis and no agenda is refused on the basis field", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1, undefined, {
          basisText: null
        });
        const result = await submit(tx, A(), draft.id, filled.rowVersion);

        expect(result.outcome).toBe("invalid");
        expect(
          result.outcome === "invalid" ? result.fields.map((f) => f.field) : []
        ).toEqual(["basisText"]);

        // The table repeats the rule for a writer that skips the API.
        await enter(tx, A(), "ssk.duty_submissions.create");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders SET status = 'in_review', current_round = 1,
              row_version = row_version + 1 WHERE id = ${draft.id}::uuid
          `,
          /INCOMPLETE|ROUND_MISMATCH/
        );
      });
    });

    test("TST-051-1: a cost order with no departure place is refused on that field, and by the table", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);

        // The state a client that skipped the cost screen could leave: the order is
        // marked as having a cost but names no departure place and no transport.
        await enter(tx, A(), "ssk.duty_costs.update");
        await tx`
          UPDATE awcms_ssk_duty_orders SET has_cost = true, row_version = row_version + 1
          WHERE id = ${draft.id}::uuid
        `;

        const result = await submit(tx, A(), draft.id, filled.rowVersion + 1);

        expect(result.outcome).toBe("invalid");
        expect(
          result.outcome === "invalid" ? result.fields.map((f) => f.field) : []
        ).toEqual(["departFrom", "transportMode"]);

        await enter(tx, A(), "ssk.duty_submissions.create");
        await refusedInSavepoint(
          tx,
          async (sp) => {
            await sp`
              INSERT INTO awcms_ssk_duty_order_rounds
                (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
              SELECT ${TENANT}, ${draft.id}::uuid, 1, id, '{}'::jsonb, ${"0".repeat(64)}, ${A()}::uuid
              FROM awcms_ssk_approval_policies WHERE org_level = 'puskesmas' LIMIT 1
            `;
            await sp`
              UPDATE awcms_ssk_duty_orders SET status = 'in_review', current_round = 1,
                row_version = row_version + 1 WHERE id = ${draft.id}::uuid
            `;
          },
          /INCOMPLETE/
        );
      });
    });

    test("TST-007-1, TST-007-2: the position of the day is frozen in the round and a later promotion does not change it", async () => {
      const sql = getAdminSql();

      await sql`
        INSERT INTO awcms_ssk_staff_positions
          (tenant_id, employment_id, unit_id, rank_grade, position_title, travel_class,
           effective_from, created_by)
        VALUES (${TENANT}, ${world.employments.execA1}::uuid, ${world.units.a}::uuid,
                'Penata, III/c', 'Pengelola Program Contoh', 'B', '2026-01-01', ${world.users.auditor}::uuid)
      `;

      try {
        await rolledBack(async (tx) => {
          const draft = await makeDraft(tx);
          const filled = await fill(tx, A(), draft.id, 1);

          expect(filled.members[0]!.rankGrade).toBe("Penata, III/c");

          const result = await submit(tx, A(), draft.id, filled.rowVersion);

          expect(result.outcome).toBe("ok");

          // The person is promoted after the submission: the recorded position ends
          // today and the next one begins. A new draft reads it, the round does not.
          await getAdminSql().begin(async (promotion) => {
            await promotion`
              UPDATE awcms_ssk_staff_positions
              SET effective_to = (now() AT TIME ZONE 'Asia/Jakarta')::date
              WHERE employment_id = ${world.employments.execA1}::uuid
            `;
            await promotion`
              INSERT INTO awcms_ssk_staff_positions
                (tenant_id, employment_id, unit_id, rank_grade, position_title, travel_class,
                 effective_from, created_by)
              VALUES (${TENANT}, ${world.employments.execA1}::uuid, ${world.units.a}::uuid,
                      'Penata Tk. I, III/d', 'Pengelola Program Contoh', 'B',
                      (now() AT TIME ZONE 'Asia/Jakarta')::date, ${world.users.auditor}::uuid)
            `;
          });

          const next = await makeDraft(tx, "Perjalanan Contoh Berikutnya");
          const nextFilled = await fill(tx, A(), next.id, 1);

          expect(nextFilled.members[0]!.rankGrade).toBe("Penata Tk. I, III/d");

          const round = (await tx`
            SELECT snapshot FROM awcms_ssk_duty_order_rounds WHERE duty_order_id = ${draft.id}::uuid
          `) as {
            snapshot: {
              members: {
                rankGrade: string;
                employeeNumber?: string;
                nipMasked: string;
              }[];
            };
          }[];

          expect(round[0]!.snapshot.members[0]!.rankGrade).toBe(
            "Penata, III/c"
          );
          // The snapshot a round keeps is masked (S1/15, REQ-035): the full number
          // is a part of its own, read only with `ssk.documents.read`.
          expect(round[0]!.snapshot.members[0]!.employeeNumber).toBeUndefined();
          expect(round[0]!.snapshot.members[0]!.nipMasked).toBe(
            `${"•".repeat(14)}0011`
          );
        });
      } finally {
        await sql`DELETE FROM awcms_ssk_staff_positions WHERE tenant_id = ${TENANT}`;
      }
    });

    test("TST-010-1: an executor on another submitted order with a cost on a shared day is refused, naming it", async () => {
      await rolledBack(async (tx) => {
        const first = await makeDraft(tx, "ST Pertama Contoh");
        const f1 = await fill(tx, A(), first.id, 1);
        const c1 = await writeCosts(tx, A(), first.id, f1.rowVersion);
        const s1 = await submit(
          tx,
          A(),
          first.id,
          c1.outcome === "ok" ? c1.costs.rowVersion : 0
        );

        expect(s1.outcome).toBe("ok");

        const second = await makeDraft(tx, "ST Kedua Contoh");
        const f2 = await fill(tx, A(), second.id, 1, undefined, {
          startsOn: "2027-02-14",
          endsOn: "2027-02-14",
          destinations: [
            {
              placeText: "Desa Contoh",
              regionCode: null,
              arriveOn: "2027-02-14",
              leaveOn: "2027-02-14"
            }
          ]
        });
        const c2 = await writeCosts(tx, A(), second.id, f2.rowVersion);
        const s2 = await submit(
          tx,
          A(),
          second.id,
          c2.outcome === "ok" ? c2.costs.rowVersion : 0
        );

        expect(s2.outcome).toBe("member_conflict");
        expect(
          s2.outcome === "member_conflict" ? s2.trackingCodes : []
        ).toEqual([first.trackingCode]);

        // The conflict check asked beforehand says the same, with the name.
        const ctx = await enter(tx, A(), "ssk.duty_orders.read");
        const conflicts = await checkConflicts(tx, ctx, {
          employmentIds: [world.employments.execA1],
          startsOn: "2027-02-14",
          endsOn: "2027-02-14",
          hasCost: true,
          ignoreDutyOrderId: second.id
        });

        expect(conflicts).toHaveLength(1);
        expect(conflicts[0]).toMatchObject({
          employmentId: world.employments.execA1,
          name: "Pelaksana Contoh 01",
          otherTrackingCode: first.trackingCode,
          overlapFrom: "2027-02-14",
          overlapTo: "2027-02-14",
          severity: "block"
        });

        // A writer that skips the API meets the guard of the table, which also
        // names the other order.
        await enter(tx, A(), "ssk.duty_submissions.create");
        await refusedInSavepoint(
          tx,
          async (sp) => {
            await sp`
              INSERT INTO awcms_ssk_duty_order_rounds
                (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
              SELECT ${TENANT}, ${second.id}::uuid, 1,
                     awcms_ssk_effective_policy(
                       ${TENANT}::uuid,
                       (SELECT u.org_level FROM awcms_ssk_units u
                        WHERE u.id = ${world.units.a}::uuid),
                       (now() AT TIME ZONE 'Asia/Jakarta')::date),
                     '{}'::jsonb, ${"0".repeat(64)}, ${A()}::uuid
            `;
            await sp`
              UPDATE awcms_ssk_duty_orders SET status = 'in_review', current_round = 1,
                row_version = row_version + 1 WHERE id = ${second.id}::uuid
            `;
          },
          new RegExp(`MEMBER_CONFLICT|${first.trackingCode}`)
        );
      });
    });

    test("TST-010-2: when one of the two has no cost the second is accepted, with a visible warning", async () => {
      await rolledBack(async (tx) => {
        const first = await makeDraft(tx, "ST Pertama Contoh");
        const f1 = await fill(tx, A(), first.id, 1);
        const c1 = await writeCosts(tx, A(), first.id, f1.rowVersion);

        await submit(
          tx,
          A(),
          first.id,
          c1.outcome === "ok" ? c1.costs.rowVersion : 0
        );

        const second = await makeDraft(tx, "ST Kedua Contoh");
        const f2 = await fill(tx, A(), second.id, 1);
        const result = await submit(tx, A(), second.id, f2.rowVersion);

        expect(result.outcome).toBe("ok");
        expect(
          result.outcome === "ok"
            ? result.submission.warnings.map((w) => [
                w.otherTrackingCode,
                w.severity
              ])
            : null
        ).toEqual([[first.trackingCode, "warn"]]);
      });
    });

    test("an order that was cancelled is not counted as a conflict", async () => {
      await rolledBack(async (tx) => {
        const first = await makeDraft(tx, "ST Pertama Contoh");
        const f1 = await fill(tx, A(), first.id, 1);
        const c1 = await writeCosts(tx, A(), first.id, f1.rowVersion);
        const rv1 = c1.outcome === "ok" ? c1.costs.rowVersion : 0;

        expect((await submit(tx, A(), first.id, rv1)).outcome).toBe("ok");

        await enter(tx, A(), "ssk.duty_submissions.create");
        await tx`
          UPDATE awcms_ssk_duty_orders
          SET status = 'cancelled', row_version = row_version + 1,
              cancel_reason = 'Dibatalkan oleh pembuatnya untuk uji.',
              cancelled_at = now(), cancelled_by = ${A()}::uuid
          WHERE id = ${first.id}::uuid
        `;

        const second = await makeDraft(tx, "ST Kedua Contoh");
        const f2 = await fill(tx, A(), second.id, 1);
        const c2 = await writeCosts(tx, A(), second.id, f2.rowVersion);
        const result = await submit(
          tx,
          A(),
          second.id,
          c2.outcome === "ok" ? c2.costs.rowVersion : 0
        );

        expect(result.outcome).toBe("ok");
        expect(
          result.outcome === "ok" ? result.submission.warnings : null
        ).toEqual([]);
      });
    });

    test("a level with no flow in force is POLICY_NOT_PUBLISHED, and nothing is written", async () => {
      await rolledBack(async (tx) => {
        const created = await makeDraft(
          tx,
          "ST Rumah Sakit Contoh",
          world.users.creatorB,
          world.units.b
        );
        const filled = await fill(tx, world.users.creatorB, created.id, 1, [
          world.employments.execB1
        ]);
        const result = await submit(
          tx,
          world.users.creatorB,
          created.id,
          filled.rowVersion
        );

        expect(result.outcome).toBe("policy_not_published");

        const rounds = (await tx`
          SELECT id FROM awcms_ssk_duty_order_rounds WHERE duty_order_id = ${created.id}::uuid
        `) as unknown[];

        expect(rounds).toEqual([]);
      });
    });
  });

  // --- THR-033 and the second layer --------------------------------------------------

  describe("scope and the second layer", () => {
    test("THR-033: an order outside the scope is not found, to every operation", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const other = world.users.creatorB;

        expect(
          await getDutyOrder(
            tx,
            await enter(tx, other, "ssk.duty_orders.read"),
            draft.id
          )
        ).toBeNull();
        expect(
          (await edit(tx, other, draft.id, 1, { title: "Judul Asing" })).outcome
        ).toBe("not_found");
        expect((await writeCosts(tx, other, draft.id, 1)).outcome).toBe(
          "not_found"
        );
        expect((await submit(tx, other, draft.id, 1)).outcome).toBe(
          "not_found"
        );
      });
    });

    test("another tenant reads and writes nothing", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const rows = (await tx`
          SELECT id FROM awcms_ssk_duty_orders WHERE id = ${draft.id}::uuid
        `) as unknown[];

        expect(rows).toHaveLength(1);
      });
      await rolledBack(async (tx) => {
        const rows =
          (await tx`SELECT id FROM awcms_ssk_duty_orders`) as unknown[];
        const destinations = (await tx`
          SELECT id FROM awcms_ssk_duty_order_destinations
        `) as unknown[];
        const lines = (await tx`
          SELECT id FROM awcms_ssk_duty_order_cost_lines
        `) as unknown[];

        expect(rows).toEqual([]);
        expect(destinations).toEqual([]);
        expect(lines).toEqual([]);
      }, OTHER_TENANT);
    });

    test("without an actor context the new tables answer nothing", async () => {
      await rolledBack(async (tx) => {
        const draft = await makeDraft(tx);
        const filled = await fill(tx, A(), draft.id, 1);

        await writeCosts(tx, A(), draft.id, filled.rowVersion);
        await tx`SELECT set_config('ssk.actor_id', '', true)`;

        for (const table of [
          "awcms_ssk_duty_order_destinations",
          "awcms_ssk_duty_order_cost_lines",
          "awcms_ssk_staff_positions"
        ]) {
          const rows = (await tx`SELECT id FROM ${tx(table)}`) as unknown[];

          expect(rows).toEqual([]);
        }
      });
    });

    test("the runtime role cannot update destinations, and the worker role reads none of the tables of a draft", async () => {
      await rolledBack(async (tx) => {
        await enter(tx, A(), "ssk.duty_orders.update");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_duty_order_destinations SET place_text = 'x'`,
          /permission denied/
        );
      });

      const privileges = (await getAdminSql()`
        SELECT has_table_privilege('awcms_worker', 'public.awcms_ssk_duty_order_cost_lines', 'SELECT') AS cost,
               has_table_privilege('awcms_worker', 'public.awcms_ssk_duty_order_destinations', 'SELECT') AS dest,
               has_table_privilege('awcms_worker', 'public.awcms_ssk_staff_positions', 'SELECT') AS pos
      `) as { cost: boolean; dest: boolean; pos: boolean }[];

      expect(privileges[0]).toEqual({ cost: false, dest: false, pos: false });
    });

    test("the print form of a document is read in scope: the order's creator and the letter office see it, another unit does not", async () => {
      const sql = getAdminSql();
      const templateId = await seedPublishedTemplate(sql, {
        tenantId: TENANT,
        drafter: world.users.auditor,
        publisher: world.users.headA,
        effectiveFrom: "2026-01-01"
      });
      const orderId = await one(sql`
        INSERT INTO awcms_ssk_duty_orders
          (tenant_id, tracking_code, unit_id, title, task_text, basis_text, starts_on, ends_on, created_by,
           status, current_round)
        VALUES (${TENANT}, 'ST-PRINT0001', ${world.units.a}::uuid, 'ST Cetak Contoh', 'Tugas', 'Dasar Contoh',
                '2027-02-12', '2027-02-12', ${A()}::uuid, 'in_review', 1)
        RETURNING id
      `);
      const roundId = await one(sql`
        INSERT INTO awcms_ssk_duty_order_rounds
          (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
        SELECT ${TENANT}, ${orderId}::uuid, 1, id, '{}'::jsonb, ${"1".repeat(64)}, ${A()}::uuid
        FROM awcms_ssk_approval_policies WHERE org_level = 'puskesmas' LIMIT 1
        RETURNING id
      `);
      const numberId = await seedDocumentNumber(sql, {
        tenantId: TENANT,
        unitId: world.units.a,
        createdBy: world.users.operator
      });
      const documentId = await one(sql`
        INSERT INTO awcms_ssk_documents
          (tenant_id, duty_order_id, round_id, document_type, number_id, template_id,
           content_snapshot, content_sha256, dated_on, issuance_mode, created_by)
        VALUES (${TENANT}, ${orderId}::uuid, ${roundId}::uuid, 'st', ${numberId}::uuid,
                ${templateId}::uuid,
                ${{ v: 1, title: "ST Cetak Contoh", blocks: [{ kind: "text", text: "Isi" }] }}::jsonb,
                ${"1".repeat(64)}, '2027-02-12', 'paper', ${world.users.operator}::uuid)
        RETURNING id
      `);

      try {
        await rolledBack(async (tx) => {
          for (const [user, visible] of [
            [A(), true],
            [world.users.operator, true],
            [world.users.creatorB, false]
          ] as const) {
            const found = await readDocumentForPrint(
              tx,
              await enter(tx, user, "ssk.documents.read"),
              documentId
            );

            expect(found !== null).toBe(visible);
          }

          const found = await readDocumentForPrint(
            tx,
            await enter(tx, A(), "ssk.documents.read"),
            documentId
          );

          expect(found?.documentType).toBe("st");
          expect(found?.dutyOrderId).toBe(orderId);
        });
      } finally {
        await sql`DELETE FROM awcms_ssk_documents WHERE id = ${documentId}::uuid`.catch(
          () => undefined
        );
      }
    });
  });

  // --- ALG-005: the lock --------------------------------------------------------------

  describe("the lock of the executors (ALG-005)", () => {
    test("two submissions at once of orders with a cost for one executor: exactly one passes", async () => {
      const sql = getAdminSql();
      const ids: { id: string; rowVersion: number; code: string }[] = [];

      try {
        for (const title of ["ST Serentak Satu", "ST Serentak Dua"]) {
          const created = await withTenantOrThrow(
            getRuntimeSql(),
            TENANT,
            async (tx) => {
              const draft = await makeDraft(tx, title);
              const filled = await fill(
                tx,
                A(),
                draft.id,
                1,
                [world.employments.execA2],
                {
                  startsOn: "2027-03-01",
                  endsOn: "2027-03-02",
                  destinations: [
                    {
                      placeText: "Desa Contoh",
                      regionCode: null,
                      arriveOn: "2027-03-01",
                      leaveOn: "2027-03-02"
                    }
                  ]
                }
              );
              const costs = await writeCosts(
                tx,
                A(),
                draft.id,
                filled.rowVersion
              );

              return {
                id: draft.id,
                code: draft.trackingCode,
                rowVersion: costs.outcome === "ok" ? costs.costs.rowVersion : 0
              };
            }
          );

          ids.push(created);
        }

        const results = await Promise.all(
          ids.map((order) =>
            withTenantOrThrow(getRuntimeSql(), TENANT, (tx) =>
              submit(tx, A(), order.id, order.rowVersion)
            )
          )
        );
        const outcomes = results.map((result) => result.outcome).sort();

        expect(outcomes).toEqual(["member_conflict", "ok"]);
      } finally {
        for (const order of ids) {
          await sql`DELETE FROM awcms_ssk_duty_order_rounds WHERE duty_order_id = ${order.id}::uuid`.catch(
            () => undefined
          );
        }
      }
    });
  });
});
