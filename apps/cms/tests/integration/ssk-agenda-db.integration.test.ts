/**
 * The agenda rules of S1/09 as the database enforces them, against a real
 * PostgreSQL, as the least-privilege runtime role with FORCE RLS in force
 * (`sql/9009`, `sql/9010`). The directory functions are the same ones the routes
 * call; the raw statements are a writer that skips the API and meets the second
 * layer.
 *
 *   TST-001-1  a draft agenda written by an employee appears in the list.
 *   TST-001-2  an end before the start is refused by the check on the table.
 *   TST-001-3  the units offered to a writer are the active ones where they work and
 *              below it, however many more they read (also TST-006-3).
 *   TST-001-4  somebody who works in no unit, or in one that was closed, is offered none
 *              (also TST-006-4).
 *   TST-001-5  a draft keeps its unit when its creator moves or the unit is closed.
 *   TST-002-1  an office holder of the unit confirms a proposed agenda written by
 *              someone else; its status is confirmed and the history says who.
 *   TST-002-2  the creator, who is also an office holder, cannot confirm their own
 *              agenda (SOD-07), and neither can a pejabat who holds no office.
 *   TST-002-3  the reason of a return is read with the agenda under the reader's own
 *              scope; a reader whose scope does not reach the agenda reads neither.
 *   TST-002-5  an acting head who works in another unit finds the proposal among what
 *              waits for them, and confirms or returns it.
 *   TST-002-6  an agenda tells its reader whether they decide on it, and it tells what the
 *              server then does.
 *   TST-003-1  three agendas of unit A and two of unit B in one month: an employee
 *              of unit A sees three, of unit B two, the auditor all five.
 *   TST-003-2  a keyword that matches nothing returns an empty page.
 *   TST-003-3  the head of a unit who works elsewhere reads its agendas next to those of
 *              their own unit, and none of the units below it.
 *   TST-003-4  a term that has not begun, is over or was ended early opens nothing.
 *   TST-082-6  the agendas that wait for the reader come in the order in which they
 *              began to wait.
 *   TST-004-1  a confirmed agenda with no duty order is cancelled with a reason, and
 *              the reason is kept on the history.
 *   TST-004-2  an agenda with an active duty order is not cancelled, and the answer
 *              names the tracking code, also when the caller cannot see that order.
 *   TST-004-4  the acting head cancels an agenda of the unit with a reason.
 *   TST-005-5  an agenda tells its reader whether they may create a duty order for its unit.
 *   TST-005-6  an agenda says when its unit is no longer active, and no duty order comes
 *              of it then.
 *   ALG-001    every transition the guard refuses is tried against the table, as a
 *              writer that skips the API would.
 *   RLS        another unit and another tenant read and write nothing.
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
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  createAgenda,
  getAgendaInScope,
  listAgendas,
  moveAgenda,
  updateAgenda,
  type AgendaMove,
  type AgendaView
} from "../../src/modules/ssk/application/agenda-directory";
import { createDutyOrder } from "../../src/modules/ssk/application/duty-order-draft";
import { enterSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import { listUnits } from "../../src/modules/ssk/application/unit-directory";
import type { AgendaWriteInput } from "../../src/modules/ssk/domain/agenda-validation";

const suite = integrationEnabled ? describe : describe.skip;

const TENANT = "a1850000-0000-4000-8000-00000000000a";
const OTHER_TENANT = "a1850000-0000-4000-8000-00000000000b";

class Rollback extends Error {}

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
    VALUES (${tenantId}, ${profileId}, ${`ag-${counter}@example.test`}, 'x')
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
): Promise<void> {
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
      (tenant_id, employment_id, office_id, employment_type, status, effective_from)
    VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01')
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
}

async function seedOfficeHolder(
  tenantId: string,
  unitId: string,
  userId: string,
  by: string,
  roleKey = "unit_head",
  term: { capacity: string; from: string; to: string | null } = {
    capacity: "definitive",
    from: "2026-01-01T00:00:00Z",
    to: null
  }
): Promise<void> {
  await getAdminSql()`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES (${tenantId}, ${unitId}, ${roleKey}, ${userId}, ${term.capacity},
            'SK Contoh 01', ${term.from}::timestamptz, ${term.to}::timestamptz, ${by})
  `;
}

type World = {
  users: Record<
    | "empA1"
    | "empA2"
    | "empB1"
    | "headA"
    | "headSelfA"
    | "pejabatNoOffice"
    | "headB"
    | "auditor"
    | "empC"
    | "otherTenant",
    string
  >;
  units: Record<"a" | "belowA" | "b" | "c" | "otherTenant", string>;
  /** The office of unit B, for somebody who works there and heads another unit. */
  officeB: string;
};

let world: World;

async function seedWorld(): Promise<World> {
  const sql = getAdminSql();

  for (const [id, code] of [
    [TENANT, "ssk-ag-a"],
    [OTHER_TENANT, "ssk-ag-b"]
  ] as const) {
    await sql`
      INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
      VALUES (${id}, ${code}, ${`${code} Name`}, ${`${code} Legal`}, 'active', 'en', 'light')
      ON CONFLICT (id) DO NOTHING
    `;
  }

  const users = {
    empA1: await seedUser(TENANT, "Pegawai Contoh 01"),
    empA2: await seedUser(TENANT, "Pegawai Contoh 02"),
    empB1: await seedUser(TENANT, "Pegawai Contoh 03"),
    headA: await seedUser(TENANT, "Pejabat Contoh 01"),
    headSelfA: await seedUser(TENANT, "Pejabat Contoh 02"),
    pejabatNoOffice: await seedUser(TENANT, "Pejabat Contoh 03"),
    headB: await seedUser(TENANT, "Pejabat Contoh 04"),
    auditor: await seedUser(TENANT, "Auditor Contoh 01"),
    empC: await seedUser(TENANT, "Pegawai Contoh 05"),
    otherTenant: await seedUser(OTHER_TENANT, "Pegawai Contoh 09")
  };

  // Unit A and unit B are siblings under one dinas: neither scope reaches the other.
  const d0 = await seedOffice(TENANT, "d0", null);
  const offA = await seedOffice(TENANT, "pkm-a", d0);
  const offB = await seedOffice(TENANT, "rs-b", d0);
  const offC = await seedOffice(TENANT, "pkm-c", d0);
  const offBelowA = await seedOffice(TENANT, "pst-a", offA);
  const offOther = await seedOffice(OTHER_TENANT, "o0", null);
  // The parent office must be a unit before a unit can sit under it.
  await seedUnit(TENANT, d0, "dinas", "DNS", users.auditor);

  const units = {
    a: await seedUnit(TENANT, offA, "puskesmas", "PKM-A", users.auditor),
    belowA: await seedUnit(TENANT, offBelowA, "pustu", "PST-A", users.auditor),
    b: await seedUnit(TENANT, offB, "rumah_sakit", "RS-B", users.auditor),
    c: await seedUnit(TENANT, offC, "puskesmas", "PKM-C", users.auditor),
    otherTenant: await seedUnit(
      OTHER_TENANT,
      offOther,
      "dinas",
      "O0",
      users.otherTenant
    )
  };

  await seedMember(TENANT, users.empA1, offA, ["ssk_pegawai"], "99500001");
  await seedMember(TENANT, users.empA2, offA, ["ssk_pegawai"], "99500002");
  await seedMember(TENANT, users.empC, offC, ["ssk_pegawai"], "99500010");
  await seedMember(TENANT, users.empB1, offB, ["ssk_pegawai"], "99500003");
  await seedMember(TENANT, users.headA, offA, ["ssk_pejabat"], "99500004");
  await seedMember(
    TENANT,
    users.headSelfA,
    offA,
    ["ssk_pegawai", "ssk_pejabat"],
    "99500005"
  );
  await seedMember(
    TENANT,
    users.pejabatNoOffice,
    offA,
    ["ssk_pejabat"],
    "99500006"
  );
  await seedMember(TENANT, users.headB, offB, ["ssk_pejabat"], "99500007");
  await seedMember(TENANT, users.auditor, d0, ["ssk_auditor"], "99500008");
  await seedMember(
    OTHER_TENANT,
    users.otherTenant,
    offOther,
    ["ssk_pegawai"],
    "99500009"
  );

  // Unit C is closed down: an agenda cannot be written for it any more.
  await sql`UPDATE awcms_ssk_units SET status = 'inactive' WHERE id = ${units.c}::uuid`;

  // Current office holders: the head of unit A, the head-who-also-writes of unit A,
  // and the head of unit B. `pejabatNoOffice` holds the product role and no office.
  await seedOfficeHolder(TENANT, units.a, users.headA, users.auditor);
  await seedOfficeHolder(
    TENANT,
    units.a,
    users.headSelfA,
    users.auditor,
    "secretary"
  );
  await seedOfficeHolder(TENANT, units.b, users.headB, users.auditor);

  return { users, units, officeB: offB };
}

type Key =
  | "ssk.agendas.read"
  | "ssk.agendas.create"
  | "ssk.agendas.update"
  | "ssk.agendas.approve"
  | "ssk.agendas.cancel"
  | "ssk.duty_orders.create"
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

const BODY: AgendaWriteInput = {
  unitId: "",
  title: "Supervisi imunisasi Contoh",
  description: "Pendampingan pencatatan dan rantai dingin vaksin.",
  startsAt: "2027-02-08T01:00:00.000Z",
  endsAt: "2027-02-08T09:00:00.000Z",
  locationText: "Puskesmas Contoh 1",
  regionCode: null
};

const bodyFor = (unitId: string, over: Partial<AgendaWriteInput> = {}) => ({
  ...BODY,
  unitId,
  ...over
});

async function draft(
  tx: Bun.TransactionSQL,
  userId: string,
  unitId: string,
  over: Partial<AgendaWriteInput> = {}
): Promise<AgendaView> {
  const ctx = await enter(tx, userId, "ssk.agendas.create");
  const result = await createAgenda(tx, ctx, bodyFor(unitId, over));

  if (result.outcome !== "ok") {
    throw new Error(`draft refused: ${result.outcome}`);
  }

  return result.agenda;
}

async function move(
  tx: Bun.TransactionSQL,
  userId: string,
  key: Key,
  agenda: AgendaView,
  action: AgendaMove,
  reason: string | null = null
) {
  const ctx = await enter(tx, userId, key);

  return moveAgenda(tx, ctx, agenda.id, action, agenda.rowVersion, reason);
}

/** A proposed agenda of unit A written by `empA1`. */
async function proposed(
  tx: Bun.TransactionSQL,
  userId = world.users.empA1,
  over: Partial<AgendaWriteInput> = {}
): Promise<AgendaView> {
  const created = await draft(tx, userId, world.units.a, over);
  const result = await move(
    tx,
    userId,
    "ssk.agendas.update",
    created,
    "propose"
  );

  if (result.outcome !== "ok") {
    throw new Error(`propose refused: ${result.outcome}`);
  }

  return result.agenda;
}

async function events(tx: Bun.TransactionSQL, agendaId: string) {
  return (await tx`
    SELECT from_status, to_status, reason, created_by
    FROM awcms_ssk_agenda_events
    WHERE agenda_id = ${agendaId}::uuid
    ORDER BY created_at, to_status
  `) as {
    from_status: string | null;
    to_status: string;
    reason: string | null;
    created_by: string;
  }[];
}

const REASON = "Kegiatan ditunda ke triwulan berikutnya.";

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

/** Somebody who works in unit B and holds an office of `unitId`, as its acting head unless told otherwise. */
async function officerFromB(
  unitId: string,
  office: {
    roleKey?: string;
    capacity?: string;
    from?: string;
    to?: string | null;
  } = {},
  roles: readonly string[] = ["ssk_pejabat"]
): Promise<string> {
  const userId = await seedUser(TENANT, "Pejabat Contoh 05");

  await seedMember(
    TENANT,
    userId,
    world.officeB,
    roles,
    String(99510000 + counter)
  );
  await seedOfficeHolder(
    TENANT,
    unitId,
    userId,
    world.users.auditor,
    office.roleKey,
    {
      capacity: office.capacity ?? "acting_absent",
      from: office.from ?? inDays(-1),
      to: office.to === undefined ? inDays(30) : office.to
    }
  );

  return userId;
}

suite("ssk agendas: the database layer", () => {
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

  // --- REQ-001: a draft ---------------------------------------------------------------

  describe("a draft agenda (REQ-001)", () => {
    test("TST-001-1: a draft written by an employee appears in the list, with a history row for its creation", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a);

        expect(created.status).toBe("draft");
        expect(created.rowVersion).toBe(1);
        expect(created.createdByMe).toBe(true);
        expect(created.activeDutyOrders).toBe(0);
        expect(created.unit.id).toBe(world.units.a);

        const readCtx = await enter(tx, world.users.empA1, "ssk.agendas.read");
        const page = await listAgendas(
          tx,
          readCtx,
          {
            status: null,
            from: "2027-02-01",
            to: "2027-02-28",
            search: null,
            limit: 25
          },
          null
        );

        expect(page.items.map((item) => item.id)).toEqual([created.id]);
        expect(await events(tx, created.id)).toEqual([
          {
            from_status: null,
            to_status: "draft",
            reason: null,
            created_by: world.users.empA1
          }
        ]);
      });
    });

    test("TST-001-2: an end that is not after the start is refused by the table", async () => {
      await rolledBack(TENANT, async (tx) => {
        await enter(tx, world.users.empA1, "ssk.agendas.create");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_agendas
              (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
            VALUES (${TENANT}, ${world.units.a}, 'Kegiatan Contoh', '2027-02-08T09:00:00Z',
                    '2027-02-08T01:00:00Z', 'Lokasi Contoh', ${world.users.empA1})
          `,
          /awcms_ssk_agendas_range_check|23514/
        );
      });
    });

    test("a title or a place shorter than the contract allows is refused by the table", async () => {
      await rolledBack(TENANT, async (tx) => {
        await enter(tx, world.users.empA1, "ssk.agendas.create");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_agendas
              (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
            VALUES (${TENANT}, ${world.units.a}, 'Ab', '2027-02-08T01:00:00Z',
                    '2027-02-08T09:00:00Z', 'Lokasi Contoh', ${world.users.empA1})
          `,
          /awcms_ssk_agendas_content_check/
        );
      });
    });

    test("an employee cannot write an agenda for another unit, and cannot write in someone else's name", async () => {
      await rolledBack(TENANT, async (tx) => {
        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.create");
        const other = await createAgenda(tx, ctx, bodyFor(world.units.b));

        expect(other.outcome).toBe("scope_denied");

        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_agendas
              (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
            VALUES (${TENANT}, ${world.units.a}, 'Kegiatan Contoh', '2027-02-08T01:00:00Z',
                    '2027-02-08T09:00:00Z', 'Lokasi Contoh', ${world.users.empA2})
          `,
          /\[NOT_CREATOR\]|42501/
        );
      });
    });

    test("an agenda cannot be written for a unit that is no longer active", async () => {
      await rolledBack(TENANT, async (tx) => {
        const ctx = await enter(tx, world.users.empC, "ssk.agendas.create");
        const result = await createAgenda(tx, ctx, bodyFor(world.units.c));

        expect(result.outcome).toBe("unit_inactive");
      });
    });

    test("a row cannot be written already proposed or at another version", async () => {
      await rolledBack(TENANT, async (tx) => {
        await enter(tx, world.users.empA1, "ssk.agendas.create");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_agendas
              (tenant_id, unit_id, title, starts_at, ends_at, location_text, status, created_by)
            VALUES (${TENANT}, ${world.units.a}, 'Kegiatan Contoh', '2027-02-08T01:00:00Z',
                    '2027-02-08T09:00:00Z', 'Lokasi Contoh', 'confirmed', ${world.users.empA1})
          `,
          /\[AGENDA_NOT_DRAFT\]/
        );
      });
    });

    test("the creator changes a draft; the version moves by one; another employee of the unit cannot", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a);
        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.update");
        const changed = await updateAgenda(
          tx,
          ctx,
          created.id,
          bodyFor(world.units.a, {
            title: "Supervisi imunisasi Contoh (ubah)",
            rowVersion: 1
          })
        );

        expect(changed.outcome).toBe("ok");

        if (changed.outcome === "ok") {
          expect(changed.agenda.title).toBe(
            "Supervisi imunisasi Contoh (ubah)"
          );
          expect(changed.agenda.rowVersion).toBe(2);
        }

        const stale = await updateAgenda(
          tx,
          ctx,
          created.id,
          bodyFor(world.units.a, { rowVersion: 1 })
        );

        expect(stale.outcome).toBe("stale");

        // empA2 shares the unit, but "milik" reaches only own rows.
        const peerCtx = await enter(
          tx,
          world.users.empA2,
          "ssk.agendas.update"
        );
        const peer = await updateAgenda(
          tx,
          peerCtx,
          created.id,
          bodyFor(world.units.a, { rowVersion: 2 })
        );

        expect(peer.outcome).toBe("not_found");
      });
    });

    test("a draft cannot be moved to a unit outside the creator's reach", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a);
        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.update");
        const moved = await updateAgenda(
          tx,
          ctx,
          created.id,
          bodyFor(world.units.b, { rowVersion: 1 })
        );

        expect(moved.outcome).toBe("scope_denied");

        const again = await getAgendaInScope(
          tx,
          await enter(tx, world.users.empA1, "ssk.agendas.read"),
          created.id
        );

        expect(again?.unit.id).toBe(world.units.a);
        expect(again?.rowVersion).toBe(1);
      });
    });
  });

  // --- REQ-002: propose, confirm, return --------------------------------------------------

  describe("proposing and confirming (REQ-002, SOD-07)", () => {
    test("the creator proposes; the history gains a row", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);

        expect(agenda.status).toBe("proposed");
        expect(agenda.rowVersion).toBe(2);
        expect(
          (await events(tx, agenda.id)).map(
            (row) => `${row.from_status}>${row.to_status}`
          )
        ).toEqual(["null>draft", "draft>proposed"]);
      });
    });

    test("only the creator proposes a draft", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a);
        const peerCtx = await enter(
          tx,
          world.users.empA2,
          "ssk.agendas.update"
        );
        const result = await moveAgenda(
          tx,
          peerCtx,
          created.id,
          "propose",
          created.rowVersion,
          null
        );

        expect(result.outcome).toBe("not_found");
      });
    });

    test("TST-002-1: an office holder of the unit confirms an agenda written by someone else", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const result = await move(
          tx,
          world.users.headA,
          "ssk.agendas.approve",
          agenda,
          "confirm"
        );

        expect(result.outcome).toBe("ok");

        if (result.outcome !== "ok") {
          return;
        }

        expect(result.agenda.status).toBe("confirmed");

        const history = await events(tx, agenda.id);
        const confirmation = history.find(
          (row) => row.to_status === "confirmed"
        );

        expect(confirmation).toEqual({
          from_status: "proposed",
          to_status: "confirmed",
          reason: null,
          created_by: world.users.headA
        });
      });
    });

    test("TST-002-2: the creator, an office holder, cannot confirm their own agenda; the database refuses it too", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx, world.users.headSelfA);
        const result = await move(
          tx,
          world.users.headSelfA,
          "ssk.agendas.approve",
          agenda,
          "confirm"
        );

        expect(result.outcome).toBe("self_decision");

        // The same attempt as a writer that skips the API.
        await enter(tx, world.users.headSelfA, "ssk.agendas.approve");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'confirmed', row_version = row_version + 1
            WHERE id = ${agenda.id}::uuid
          `,
          /\[SELF_DECISION\]/
        );

        const still = await getAgendaInScope(
          tx,
          await enter(tx, world.users.headSelfA, "ssk.agendas.read"),
          agenda.id
        );

        expect(still?.status).toBe("proposed");
      });
    });

    test("a pejabat who holds no office in the unit cannot confirm; the database refuses it too", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const result = await move(
          tx,
          world.users.pejabatNoOffice,
          "ssk.agendas.approve",
          agenda,
          "confirm"
        );

        expect(result.outcome).toBe("not_office_holder");

        await enter(tx, world.users.pejabatNoOffice, "ssk.agendas.approve");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'confirmed', row_version = row_version + 1
            WHERE id = ${agenda.id}::uuid
          `,
          /\[NOT_OFFICE_HOLDER\]/
        );
      });
    });

    test("an office holder of another unit neither sees nor confirms the agenda", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const result = await move(
          tx,
          world.users.headB,
          "ssk.agendas.approve",
          agenda,
          "confirm"
        );

        expect(result.outcome).toBe("not_found");

        await enter(tx, world.users.headB, "ssk.agendas.approve");

        const changed = (await tx`
          UPDATE awcms_ssk_agendas
          SET status = 'confirmed', row_version = row_version + 1
          WHERE id = ${agenda.id}::uuid
          RETURNING id
        `) as unknown[];

        expect(changed).toHaveLength(0);
      });
    });

    test("an employee with no approving role neither sees a proposal as an officer nor confirms it", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const result = await move(
          tx,
          world.users.empA2,
          "ssk.agendas.approve",
          agenda,
          "confirm"
        );

        expect(result.outcome).toBe("not_found");
      });
    });

    test("an office holder returns a proposal with a reason; the reason is on the history; the creator can change it again", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const missing = await move(
          tx,
          world.users.headA,
          "ssk.agendas.approve",
          agenda,
          "return",
          null
        );

        expect(missing.outcome).toBe("reason_required");

        const result = await move(
          tx,
          world.users.headA,
          "ssk.agendas.approve",
          agenda,
          "return",
          "Mohon lengkapi tempat kegiatan."
        );

        expect(result.outcome).toBe("ok");

        if (result.outcome !== "ok") {
          return;
        }

        expect(result.agenda.status).toBe("draft");

        const returned = (await events(tx, agenda.id)).find(
          (row) => row.from_status === "proposed" && row.to_status === "draft"
        );

        expect(returned?.reason).toBe("Mohon lengkapi tempat kegiatan.");
        expect(returned?.created_by).toBe(world.users.headA);

        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.update");
        const changed = await updateAgenda(
          tx,
          ctx,
          agenda.id,
          bodyFor(world.units.a, {
            locationText: "Puskesmas Contoh 2",
            rowVersion: result.agenda.rowVersion
          })
        );

        expect(changed.outcome).toBe("ok");
      });
    });

    test("TST-002-3: the reason of a return is read with the agenda under the reader's own scope, and by nobody else", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const reason = "Mohon lengkapi tempat kegiatan.";

        await move(
          tx,
          world.users.headA,
          "ssk.agendas.approve",
          agenda,
          "return",
          reason
        );

        for (const reader of [
          world.users.empA1,
          world.users.empA2,
          world.users.auditor
        ]) {
          const ctx = await enter(tx, reader, "ssk.agendas.read");
          const own = await getAgendaInScope(tx, ctx, agenda.id);

          expect(own?.lastReason).toMatchObject({
            reason,
            givenBy: "officer"
          });

          const page = await listAgendas(
            tx,
            ctx,
            { status: "draft", from: null, to: null, search: null, limit: 50 },
            null
          );

          expect(
            page.items.find((item) => item.id === agenda.id)?.lastReason?.reason
          ).toBe(reason);
        }

        const other = await enter(tx, world.users.empB1, "ssk.agendas.read");

        expect(await getAgendaInScope(tx, other, agenda.id)).toBeNull();
        expect(await events(tx, agenda.id)).toEqual([]);
      });
    });

    test("a raw return without a reason is refused by the database", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);

        await enter(tx, world.users.headA, "ssk.agendas.approve");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'draft', row_version = row_version + 1
            WHERE id = ${agenda.id}::uuid
          `,
          /\[REASON_REQUIRED\]/
        );
      });
    });

    test("a stale version is refused and a proposal cannot be proposed again", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const ctx = await enter(tx, world.users.headA, "ssk.agendas.approve");
        const stale = await moveAgenda(tx, ctx, agenda.id, "confirm", 1, null);

        expect(stale.outcome).toBe("stale");

        const again = await move(
          tx,
          world.users.empA1,
          "ssk.agendas.update",
          agenda,
          "propose"
        );

        expect(again.outcome).toBe("state_conflict");
      });
    });
  });

  // --- REQ-003: scope and search ---------------------------------------------------------------

  describe("the list (REQ-003)", () => {
    const FEB = { from: "2027-02-01", to: "2027-02-28" };

    test("TST-003-1: three agendas of unit A and two of unit B in one month are three, two and five by reader", async () => {
      await rolledBack(TENANT, async (tx) => {
        for (const day of [1, 2, 3]) {
          await draft(tx, world.users.empA1, world.units.a, {
            title: `Agenda A hari ${day}`,
            startsAt: `2027-02-0${day}T01:00:00.000Z`,
            endsAt: `2027-02-0${day}T05:00:00.000Z`
          });
        }

        for (const day of [4, 5]) {
          await draft(tx, world.users.empB1, world.units.b, {
            title: `Agenda B hari ${day}`,
            startsAt: `2027-02-0${day}T01:00:00.000Z`,
            endsAt: `2027-02-0${day}T05:00:00.000Z`
          });
        }

        const titles = async (userId: string) => {
          const ctx = await enter(tx, userId, "ssk.agendas.read");
          const page = await listAgendas(
            tx,
            ctx,
            { status: null, ...FEB, search: null, limit: 25 },
            null
          );

          return page.items.map((item) => item.title);
        };

        expect(await titles(world.users.empA1)).toEqual([
          "Agenda A hari 1",
          "Agenda A hari 2",
          "Agenda A hari 3"
        ]);
        // empA2 is in unit A: the read scope is the unit, not the creator.
        expect(await titles(world.users.empA2)).toHaveLength(3);
        expect(await titles(world.users.empB1)).toEqual([
          "Agenda B hari 4",
          "Agenda B hari 5"
        ]);
        expect(await titles(world.users.auditor)).toHaveLength(5);
      });
    });

    test("TST-003-2: a keyword that matches nothing returns an empty page; one that matches finds it", async () => {
      await rolledBack(TENANT, async (tx) => {
        await draft(tx, world.users.empA1, world.units.a, {
          title: "Rapat koordinasi imunisasi"
        });

        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.read");
        const none = await listAgendas(
          tx,
          ctx,
          { status: null, ...FEB, search: "tidak-ada-yang-cocok", limit: 25 },
          null
        );
        const found = await listAgendas(
          tx,
          ctx,
          { status: null, ...FEB, search: "IMUNISASI", limit: 25 },
          null
        );

        expect(none.items).toEqual([]);
        expect(none.nextCursor).toBeNull();
        expect(found.items).toHaveLength(1);
      });
    });

    test("the period filter keeps an agenda that overlaps it and drops one that does not; a literal percent is not a wildcard", async () => {
      await rolledBack(TENANT, async (tx) => {
        await draft(tx, world.users.empA1, world.units.a, {
          title: "Lintas bulan",
          startsAt: "2027-01-31T10:00:00.000Z",
          endsAt: "2027-02-01T03:00:00.000Z"
        });
        await draft(tx, world.users.empA1, world.units.a, {
          title: "Bulan Maret",
          startsAt: "2027-03-10T01:00:00.000Z",
          endsAt: "2027-03-10T05:00:00.000Z"
        });

        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.read");
        const feb = await listAgendas(
          tx,
          ctx,
          { status: null, ...FEB, search: null, limit: 25 },
          null
        );
        const percent = await listAgendas(
          tx,
          ctx,
          { status: null, from: null, to: null, search: "%", limit: 25 },
          null
        );

        expect(feb.items.map((item) => item.title)).toEqual(["Lintas bulan"]);
        expect(percent.items).toEqual([]);
      });
    });

    test("pages follow the start order and the cursor continues without a gap or a repeat", async () => {
      await rolledBack(TENANT, async (tx) => {
        for (const day of [1, 2, 3]) {
          await draft(tx, world.users.empA1, world.units.a, {
            title: `Agenda A hari ${day}`,
            startsAt: `2027-02-0${day}T01:00:00.000Z`,
            endsAt: `2027-02-0${day}T05:00:00.000Z`
          });
        }

        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.read");
        const { decodeKeysetCursor } =
          await import("../../src/modules/_shared/keyset-pagination");
        const first = await listAgendas(
          tx,
          ctx,
          { status: null, ...FEB, search: null, limit: 2 },
          null
        );

        expect(first.items.map((item) => item.title)).toEqual([
          "Agenda A hari 1",
          "Agenda A hari 2"
        ]);
        expect(first.nextCursor).not.toBeNull();

        const second = await listAgendas(
          tx,
          ctx,
          { status: null, ...FEB, search: null, limit: 2 },
          decodeKeysetCursor(first.nextCursor!)
        );

        expect(second.items.map((item) => item.title)).toEqual([
          "Agenda A hari 3"
        ]);
        expect(second.nextCursor).toBeNull();
      });
    });

    test("TST-082-6: what waits comes in the order in which it began to wait, page by page", async () => {
      // As the superuser, so that the history can be given times of its own; the reading
      // is done as the runtime role.
      const attempt = getAdminSql().begin(async (tx) => {
        const { empA1, headA, headSelfA } = world.users;
        const waits: [title: string, writtenBy: string, hours: number][] = [
          ["Usulan kedua", empA1, 1],
          ["Usulan pertama", empA1, 3],
          ["Dikembalikan", headSelfA, 2],
          ["Usulan ketiga", empA1, 1]
        ];

        await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
        await tx`ALTER TABLE awcms_ssk_agenda_events DISABLE TRIGGER USER`;

        for (const [index, [title, writtenBy, hours]] of waits.entries()) {
          const created = await draft(tx, writtenBy, world.units.a, {
            title,
            startsAt: `2028-03-0${index + 1}T01:00:00.000Z`,
            endsAt: `2028-03-0${index + 1}T05:00:00.000Z`
          });
          const sent = await move(
            tx,
            writtenBy,
            "ssk.agendas.update",
            created,
            "propose"
          );

          if (sent.outcome === "ok" && writtenBy === headSelfA) {
            await move(
              tx,
              headA,
              "ssk.agendas.approve",
              sent.agenda,
              "return",
              REASON
            );
          }

          await tx`
            UPDATE awcms_ssk_agenda_events
            SET created_at = now() - make_interval(hours => ${hours})
            WHERE agenda_id = ${created.id}::uuid
          `;
        }

        await tx`ALTER TABLE awcms_ssk_agenda_events ENABLE TRIGGER USER`;
        await tx`SET LOCAL ROLE awcms_app`;

        const { decodeKeysetCursor } =
          await import("../../src/modules/_shared/keyset-pagination");
        const ctx = await enter(tx, headSelfA, "ssk.agendas.read");
        const pageAfter = (cursor: string | null) =>
          listAgendas(
            tx,
            ctx,
            {
              status: null,
              from: "2028-03-01",
              to: "2028-03-31",
              awaitingMe: true,
              search: null,
              limit: 3
            },
            cursor ? decodeKeysetCursor(cursor) : null
          );
        const first = await pageAfter(null);
        const second = await pageAfter(first.nextCursor);
        const titles = [...first.items, ...second.items].map(
          (item) => item.title
        );

        expect(first.items).toHaveLength(3);
        expect(titles.slice(0, 2)).toEqual(["Usulan pertama", "Dikembalikan"]);
        // Two that began to wait at the same instant, one on each page.
        expect(titles.slice(2).sort()).toEqual([
          "Usulan kedua",
          "Usulan ketiga"
        ]);
        expect(second.nextCursor).toBeNull();

        throw new Rollback("rollback");
      });

      await expect(attempt).rejects.toBeInstanceOf(Rollback);
    });

    test("another tenant reads nothing, and a connection with no actor reads and writes nothing", async () => {
      // Committed on purpose, in a month no other test reads: the second tenant's
      // read below runs on another connection and must not see the row either.
      const agendaId = await one(getAdminSql()`
        INSERT INTO awcms_ssk_agendas
          (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
        VALUES (${TENANT}, ${world.units.a}, 'Agenda lintas tenant', '2028-07-08T01:00:00Z',
                '2028-07-08T09:00:00Z', 'Lokasi Contoh', ${world.users.empA1})
        RETURNING id
      `);

      await rolledBack(TENANT, async (tx) => {
        const own = await getAgendaInScope(
          tx,
          await enter(tx, world.users.empA1, "ssk.agendas.read"),
          agendaId
        );

        expect(own?.title).toBe("Agenda lintas tenant");

        await tx`SELECT set_config('ssk.actor_id', '', true)`;

        const hidden = (await tx`
          SELECT id FROM awcms_ssk_agendas WHERE id = ${agendaId}::uuid
        `) as unknown[];

        expect(hidden).toHaveLength(0);
      });

      await rolledBack(OTHER_TENANT, async (tx) => {
        const ctx = await enter(
          tx,
          world.users.otherTenant,
          "ssk.agendas.read",
          OTHER_TENANT
        );
        const page = await listAgendas(
          tx,
          ctx,
          { status: null, from: null, to: null, search: null, limit: 50 },
          null
        );

        expect(page.items).toEqual([]);
        expect(await getAgendaInScope(tx, ctx, agendaId)).toBeNull();
      });
    });
  });

  // --- REQ-004: cancel ----------------------------------------------------------------------------

  describe("cancelling (REQ-004)", () => {
    test("TST-004-1: a confirmed agenda with no duty order is cancelled with a reason, kept on the history", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const confirmed = await move(
          tx,
          world.users.headA,
          "ssk.agendas.approve",
          agenda,
          "confirm"
        );

        expect(confirmed.outcome).toBe("ok");

        if (confirmed.outcome !== "ok") {
          return;
        }

        const missing = await move(
          tx,
          world.users.empA1,
          "ssk.agendas.cancel",
          confirmed.agenda,
          "cancel",
          null
        );

        expect(missing.outcome).toBe("reason_required");

        const cancelled = await move(
          tx,
          world.users.empA1,
          "ssk.agendas.cancel",
          confirmed.agenda,
          "cancel",
          REASON
        );

        expect(cancelled.outcome).toBe("ok");

        if (cancelled.outcome !== "ok") {
          return;
        }

        expect(cancelled.agenda.status).toBe("cancelled");

        const row = (await events(tx, agenda.id)).find(
          (entry) => entry.to_status === "cancelled"
        );

        expect(row).toEqual({
          from_status: "confirmed",
          to_status: "cancelled",
          reason: REASON,
          created_by: world.users.empA1
        });
      });
    });

    test("an office holder of the unit may cancel an agenda written by someone else; another employee may not", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);
        const peer = await move(
          tx,
          world.users.empA2,
          "ssk.agendas.cancel",
          agenda,
          "cancel",
          REASON
        );

        expect(peer.outcome).toBe("not_found");

        const head = await move(
          tx,
          world.users.headA,
          "ssk.agendas.cancel",
          agenda,
          "cancel",
          REASON
        );

        expect(head.outcome).toBe("ok");
      });
    });

    test("TST-004-2: an agenda with an active duty order is not cancelled, and the answer names its tracking code, also one the caller cannot see", async () => {
      const admin = getAdminSql();
      // Committed on purpose: the duty orders are written by another connection, and
      // their foreign key needs a visible agenda. Unit A's order is written by an
      // employee of unit B, so nothing in the creator's scope reaches it.
      const agendaId = await one(admin`
        INSERT INTO awcms_ssk_agendas
          (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
        VALUES (${TENANT}, ${world.units.a}, 'Agenda dengan ST', '2027-04-08T01:00:00Z',
                '2027-04-08T09:00:00Z', 'Lokasi Contoh', ${world.users.empA1})
        RETURNING id
      `);

      await admin`UPDATE awcms_ssk_agendas SET status = 'proposed', row_version = 2 WHERE id = ${agendaId}::uuid`;
      await admin`UPDATE awcms_ssk_agendas SET status = 'confirmed', row_version = 3 WHERE id = ${agendaId}::uuid`;

      const dutyOrder = (code: string, status: string) => admin`
        INSERT INTO awcms_ssk_duty_orders
          (tenant_id, tracking_code, unit_id, agenda_id, title, task_text, starts_on, ends_on,
           status, created_by)
        VALUES (${TENANT}, ${code}, ${world.units.b}, ${agendaId}::uuid, 'ST Contoh',
                'Tugas contoh', '2027-04-08', '2027-04-08', ${status}, ${world.users.empB1})
      `;

      await dutyOrder("CONTOH-ST-REVIEW", "in_review");
      await dutyOrder("CONTOH-ST-CANCELLED", "cancelled");

      await rolledBack(TENANT, async (tx) => {
        const readCtx = await enter(tx, world.users.empA1, "ssk.agendas.read");
        const before = await getAgendaInScope(tx, readCtx, agendaId);

        expect(before?.activeDutyOrders).toBe(1);

        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.cancel");
        const refused = await moveAgenda(
          tx,
          ctx,
          agendaId,
          "cancel",
          before!.rowVersion,
          REASON
        );

        expect(refused).toEqual({
          outcome: "active_orders",
          trackingCodes: ["CONTOH-ST-REVIEW"]
        });

        // The same attempt as a writer that skips the API.
        await enter(tx, world.users.empA1, "ssk.agendas.cancel");
        await tx`SELECT set_config('ssk.agenda_reason', ${REASON}, true)`;
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'cancelled', row_version = row_version + 1
            WHERE id = ${agendaId}::uuid
          `,
          /AGENDA_HAS_ACTIVE_ORDER[\s\S]*CONTOH-ST-REVIEW/
        );

        const same = await getAgendaInScope(tx, readCtx, agendaId);

        expect(same?.status).toBe("confirmed");
      });

      // Once the letter is rejected, only the cancelled one is left and neither counts.
      await admin`
        UPDATE awcms_ssk_duty_orders SET status = 'rejected'
        WHERE tenant_id = ${TENANT} AND tracking_code = 'CONTOH-ST-REVIEW'
      `;

      await rolledBack(TENANT, async (tx) => {
        const readCtx = await enter(tx, world.users.empA1, "ssk.agendas.read");
        const open = await getAgendaInScope(tx, readCtx, agendaId);

        expect(open?.activeDutyOrders).toBe(0);

        const cancelled = await moveAgenda(
          tx,
          await enter(tx, world.users.empA1, "ssk.agendas.cancel"),
          agendaId,
          "cancel",
          open!.rowVersion,
          REASON
        );

        expect(cancelled.outcome).toBe("ok");
      });
    });
  });

  // --- OD-31: the head of a unit who works elsewhere ----------------------------------------------

  describe("the head of a unit who works elsewhere (ALG-007 step 7, OD-31)", () => {
    // Other tests of this file leave agendas in unit A behind; these are told from them by title.
    const OF_A = "OD-31 A";
    const BELOW_A = "OD-31 di bawah A";
    const OF_B = "OD-31 B";

    const agendaOf = (
      tx: Bun.TransactionSQL,
      unitId: string,
      title: string,
      writtenBy = world.users.empA1
    ) => draft(tx, writtenBy, unitId, { title });

    const waitingInA = (tx: Bun.TransactionSQL) =>
      proposed(tx, world.users.empA1, { title: OF_A });

    /** What a reader is shown: by the list, and by the policies to a statement without a scope of its own. */
    async function titles(
      tx: Bun.TransactionSQL,
      userId: string,
      awaitingMe = false
    ): Promise<string[]> {
      const ctx = await enter(tx, userId, "ssk.agendas.read");
      const page = await listAgendas(
        tx,
        ctx,
        {
          status: null,
          from: null,
          to: null,
          awaitingMe,
          search: "OD-31",
          limit: 50
        },
        null
      );
      const shown = page.items.map((item) => item.title).sort();

      if (!awaitingMe) {
        const rows = (await tx`
          SELECT title FROM awcms_ssk_agendas WHERE title LIKE 'OD-31%'
        `) as { title: string }[];

        expect(rows.map((row) => row.title).sort()).toEqual(shown);
      }

      return shown;
    }

    test("TST-003-3: an acting head reads the agendas of that unit next to those of their own, and none of the units below it", async () => {
      const acting = await officerFromB(world.units.a);

      await rolledBack(TENANT, async (tx) => {
        const headed = await agendaOf(tx, world.units.a, OF_A);
        const below = await agendaOf(tx, world.units.belowA, BELOW_A);

        await agendaOf(tx, world.units.b, OF_B, world.users.empB1);
        expect(await titles(tx, acting)).toEqual([OF_A, OF_B]);

        const ctx = await enter(tx, acting, "ssk.agendas.read");

        expect(await getAgendaInScope(tx, ctx, headed.id)).toMatchObject({
          id: headed.id,
          createdByMe: false
        });
        expect(await getAgendaInScope(tx, ctx, below.id)).toBeNull();
      });
    });

    test("TST-003-4: a term that has not begun, is over or was ended early opens nothing", async () => {
      const early = await officerFromB(world.units.a, { from: inDays(1) });
      const late = await officerFromB(world.units.a, {
        from: inDays(-30),
        to: inDays(-1)
      });
      const ended = await officerFromB(world.units.a);

      await rolledBack(TENANT, async (tx) => {
        const agenda = await waitingInA(tx);

        expect(await titles(tx, ended)).toEqual([OF_A]);
        await getAdminSql()`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Pejabat definitif kembali bertugas.'
          WHERE tenant_user_id = ${ended}::uuid
        `;

        for (const reader of [early, late, ended]) {
          expect(await titles(tx, reader)).toEqual([]);
          expect(await titles(tx, reader, true)).toEqual([]);
          expect(
            await getAgendaInScope(
              tx,
              await enter(tx, reader, "ssk.agendas.read"),
              agenda.id
            )
          ).toBeNull();
          expect(
            await move(tx, reader, "ssk.agendas.approve", agenda, "confirm")
          ).toEqual({ outcome: "not_found" });
        }
      });
    });

    test("TST-002-5: a proposal waits for the acting head, who confirms or returns it", async () => {
      const acting = await officerFromB(world.units.a, {
        capacity: "acting_vacant"
      });

      await rolledBack(TENANT, async (tx) => {
        for (const [action, status, reason] of [
          ["return", "draft", REASON],
          ["confirm", "confirmed", null]
        ] as const) {
          const agenda = await waitingInA(tx);

          expect(await titles(tx, acting, true)).toEqual([OF_A]);
          expect(
            await move(
              tx,
              acting,
              "ssk.agendas.approve",
              agenda,
              action,
              reason
            )
          ).toMatchObject({ outcome: "ok", agenda: { status } });
          expect(await events(tx, agenda.id)).toContainEqual({
            from_status: "proposed",
            to_status: status,
            reason,
            created_by: acting
          });
          expect(await titles(tx, acting, true)).toEqual([]);
        }
      });
    });

    test("TST-004-4: the acting head cancels an agenda of the unit with a reason", async () => {
      const acting = await officerFromB(world.units.a);

      await rolledBack(TENANT, async (tx) => {
        const agenda = await waitingInA(tx);

        expect(
          await move(tx, acting, "ssk.agendas.cancel", agenda, "cancel", REASON)
        ).toMatchObject({ outcome: "ok", agenda: { status: "cancelled" } });
        expect(await events(tx, agenda.id)).toContainEqual({
          from_status: "proposed",
          to_status: "cancelled",
          reason: REASON,
          created_by: acting
        });
      });
    });

    test("a definitive head who works elsewhere reads the agendas of every unit they head", async () => {
      const { a, belowA } = world.units;
      const definitive = { capacity: "definitive", to: null };
      const head = await officerFromB(a, {
        ...definitive,
        roleKey: "final_approver"
      });

      await seedOfficeHolder(
        TENANT,
        belowA,
        head,
        world.users.auditor,
        "unit_head",
        { ...definitive, from: inDays(-1) }
      );

      await rolledBack(TENANT, async (tx) => {
        await agendaOf(tx, a, OF_A);
        await agendaOf(tx, belowA, BELOW_A);
        expect(await titles(tx, head)).toEqual([OF_A, BELOW_A]);
      });
    });

    test("the final approver heads an institution, not a unit within it; no other office and no other role opens a unit", async () => {
      const { a, belowA } = world.units;
      const officers: [string, string, string, string[]][] = [
        // unit, office, role of the account, what it opens
        [a, "final_approver", "ssk_pejabat", [OF_A]],
        [belowA, "unit_head", "ssk_pejabat", [BELOW_A]],
        [belowA, "final_approver", "ssk_pejabat", []],
        [a, "secretary", "ssk_pejabat", []],
        [a, "admin_head", "ssk_pejabat", []],
        [a, "finance_verifier", "ssk_pejabat", []],
        [a, "commitment_officer", "ssk_pejabat", []],
        [a, "unit_head", "ssk_pegawai", []]
      ];
      const readers: [string, string[]][] = [];

      for (const [unitId, roleKey, role, opens] of officers) {
        readers.push([await officerFromB(unitId, { roleKey }, [role]), opens]);
      }

      await rolledBack(TENANT, async (tx) => {
        await agendaOf(tx, a, OF_A);
        await agendaOf(tx, belowA, BELOW_A);

        const shown: string[][] = [];

        for (const [reader] of readers) shown.push(await titles(tx, reader));
        expect(shown).toEqual(readers.map(([, opens]) => opens));
      });
    });

    test("heading a unit lets nobody write an agenda or a duty order for it, nor move a draft there", async () => {
      const acting = await officerFromB(world.units.a, {}, [
        "ssk_pegawai",
        "ssk_pejabat"
      ]);

      await rolledBack(TENANT, async (tx) => {
        const own = await draft(tx, acting, world.units.b);

        expect(
          await createAgenda(
            tx,
            await enter(tx, acting, "ssk.agendas.create"),
            bodyFor(world.units.a)
          )
        ).toEqual({ outcome: "scope_denied" });
        expect(
          await updateAgenda(
            tx,
            await enter(tx, acting, "ssk.agendas.update"),
            own.id,
            bodyFor(world.units.a, { rowVersion: own.rowVersion })
          )
        ).toEqual({ outcome: "scope_denied" });
        expect(
          await createDutyOrder(
            tx,
            await enter(tx, acting, "ssk.duty_orders.create"),
            { unitId: world.units.a, agendaId: null, title: "ST Contoh" }
          )
        ).toEqual({ outcome: "scope_denied" });
      });
    });
  });

  // --- ALG-001: what an agenda says about its reader ------------------------------------------------

  describe("what an agenda tells its reader (ALG-001)", () => {
    // Other tests of this file leave agendas behind; these are told from them by title.
    const TOLD = "Contoh untuk pembacanya";

    /** What the reader is told about one agenda, by the list and by the agenda itself; `null` when out of scope. */
    async function toldTo(
      tx: Bun.TransactionSQL,
      userId: string,
      agendaId: string
    ) {
      const ctx = await enter(tx, userId, "ssk.agendas.read");
      const one = await getAgendaInScope(tx, ctx, agendaId);
      const page = await listAgendas(
        tx,
        ctx,
        { status: null, from: null, to: null, search: TOLD, limit: 50 },
        null
      );

      expect(page.items.find((item) => item.id === agendaId) ?? null).toEqual(
        one
      );

      return one;
    }

    /** One draft in unit A, one in the unit below it and one in unit B. */
    async function oneInEachUnit(tx: Bun.TransactionSQL): Promise<string[]> {
      const { a, belowA, b } = world.units;
      const { empA1, empB1 } = world.users;
      const ids: string[] = [];

      for (const [unitId, writer] of [
        [a, empA1],
        [belowA, empA1],
        [b, empB1]
      ] as const) {
        ids.push((await draft(tx, writer, unitId, { title: TOLD })).id);
      }

      return ids;
    }

    test("TST-002-6: a reader decides where they hold an office now, and nowhere else", async () => {
      const { users, units } = world;
      const readers: [string, (boolean | null)[]][] = [
        // reader, what the agendas of unit A, of the unit below it and of unit B say
        [users.headA, [true, false, null]],
        [users.headSelfA, [true, false, null]],
        [users.pejabatNoOffice, [false, false, null]],
        [users.empA1, [false, false, null]],
        [users.auditor, [false, false, false]],
        [users.headB, [null, null, true]],
        [await officerFromB(units.a), [true, null, false]],
        [
          await officerFromB(units.b, { from: inDays(-30), to: inDays(-1) }),
          [null, null, false]
        ],
        // The office without the role that decides.
        [await officerFromB(units.b, {}, ["ssk_pegawai"]), [null, null, false]]
      ];

      await rolledBack(TENANT, async (tx) => {
        const ids = await oneInEachUnit(tx);
        const said: (boolean | null)[][] = [];

        for (const [reader] of readers) {
          const row: (boolean | null)[] = [];

          for (const id of ids) {
            row.push((await toldTo(tx, reader, id))?.mayDecide ?? null);
          }
          said.push(row);
        }
        expect(said).toEqual(readers.map(([, expected]) => expected));
      });
    });

    test("TST-005-5: a reader creates duty orders for their own unit and those below it, whatever else they read", async () => {
      const { users, units } = world;
      const readers: [string, (boolean | null)[]][] = [
        [users.empA1, [true, true, null]],
        [users.headSelfA, [true, true, null]],
        [users.headA, [false, false, null]],
        [users.auditor, [false, false, false]],
        [
          await officerFromB(units.a, {}, ["ssk_pegawai", "ssk_pejabat"]),
          [false, null, true]
        ],
        // An auditor reads every unit, also when they work in one.
        [
          await officerFromB(units.b, {}, ["ssk_pegawai", "ssk_auditor"]),
          [false, false, true]
        ]
      ];

      await rolledBack(TENANT, async (tx) => {
        const ids = await oneInEachUnit(tx);
        const said: (boolean | null)[][] = [];

        for (const [reader] of readers) {
          const row: (boolean | null)[] = [];

          for (const id of ids) {
            row.push(
              (await toldTo(tx, reader, id))?.mayCreateDutyOrder ?? null
            );
          }
          said.push(row);
        }
        expect(said).toEqual(readers.map(([, expected]) => expected));
      });
    });

    test("what the agenda says is what the server does", async () => {
      const { users, units } = world;
      const headBelow = await officerFromB(units.belowA);
      const readers = {
        empA1: users.empA1,
        headA: users.headA,
        headSelfA: users.headSelfA,
        pejabatNoOffice: users.pejabatNoOffice,
        auditor: users.auditor,
        headB: users.headB,
        headBelow,
        actingInA: await officerFromB(units.a, {}, [
          "ssk_pegawai",
          "ssk_pejabat"
        ]),
        formerInB: await officerFromB(units.b, {
          from: inDays(-30),
          to: inDays(-1)
        })
      };
      const written = [
        // unit, who writes its agendas, who confirms them
        ["a", units.a, users.empA2, users.headA],
        ["belowA", units.belowA, users.empA2, headBelow],
        ["b", units.b, users.empB1, users.headB]
      ] as const;

      await rolledBack(TENANT, async (tx) => {
        const said: string[] = [];
        const done: string[] = [];

        for (const [reader, userId] of Object.entries(readers)) {
          for (const [unit, unitId, writer, confirmer] of written) {
            const waiting = () => proposed(tx, writer, { unitId, title: TOLD });
            const returned = await waiting();
            const cancelled = await waiting();
            const confirmed = await waiting();
            const told = await toldTo(tx, userId, returned.id);

            await move(
              tx,
              confirmer,
              "ssk.agendas.approve",
              confirmed,
              "confirm"
            );
            for (const [action, says, outcome] of [
              [
                "return",
                told?.mayDecide,
                await move(
                  tx,
                  userId,
                  "ssk.agendas.approve",
                  returned,
                  "return",
                  REASON
                )
              ],
              [
                "cancel",
                told?.mayDecide,
                await move(
                  tx,
                  userId,
                  "ssk.agendas.cancel",
                  cancelled,
                  "cancel",
                  REASON
                )
              ],
              [
                "createDutyOrder",
                told?.mayCreateDutyOrder,
                await createDutyOrder(
                  tx,
                  await enter(tx, userId, "ssk.duty_orders.create"),
                  { unitId, agendaId: confirmed.id, title: null }
                )
              ]
            ] as const) {
              if (says) said.push(`${reader} ${action} ${unit}`);
              if (outcome.outcome === "ok") {
                done.push(`${reader} ${action} ${unit}`);
              }
            }
          }
        }
        expect(done).toEqual(said);
        expect(done).toContain("actingInA return a");
        expect(done).toContain("actingInA createDutyOrder b");
      });
    });

    test("the answer to a write says it too, of the one who wrote", async () => {
      const { empA1, headSelfA } = world.users;
      const { a } = world.units;
      const acting = await officerFromB(a, {}, ["ssk_pegawai", "ssk_pejabat"]);

      await rolledBack(TENANT, async (tx) => {
        for (const [writer, mayDecide] of [
          [empA1, false],
          [headSelfA, true]
        ] as const) {
          const told = { mayDecide, mayCreateDutyOrder: true };
          const written = await draft(tx, writer, a);

          expect(written).toMatchObject(told);
          expect(
            await updateAgenda(
              tx,
              await enter(tx, writer, "ssk.agendas.update"),
              written.id,
              bodyFor(a, { rowVersion: written.rowVersion })
            )
          ).toMatchObject({ outcome: "ok", agenda: told });
          expect(
            await move(
              tx,
              writer,
              "ssk.agendas.update",
              { ...written, rowVersion: written.rowVersion + 1 },
              "propose"
            )
          ).toMatchObject({ outcome: "ok", agenda: told });
        }

        // Who confirms for another unit does not create its duty order.
        expect(
          await move(
            tx,
            acting,
            "ssk.agendas.approve",
            await proposed(tx),
            "confirm"
          )
        ).toMatchObject({
          outcome: "ok",
          agenda: { mayDecide: true, mayCreateDutyOrder: false }
        });
      });
    });
  });

  // --- ALG-007 item 8: the units offered to a writer ------------------------------------------------

  describe("the units offered for a new agenda or duty order (ALG-007)", () => {
    const WHAT = ["agenda", "duty_order"] as const;
    /** A unit below unit A that was closed down after an agenda was confirmed for it. */
    let closed = "";
    let confirmed = "";
    let left = "";

    const read = (
      tx: Bun.TransactionSQL,
      userId: string,
      mayCreate: (typeof WHAT)[number] | null
    ) =>
      enter(tx, userId, "ssk.units.read")
        .then((ctx) =>
          listUnits(tx, ctx, { search: null, limit: 50, mayCreate }, null)
        )
        .then(({ items }) => items.map(({ id }) => id).sort());

    /** Ends the present term of employment, half a year ago. */
    const leaves = (userId: string) =>
      one(getAdminSql()`
        UPDATE awcms_hr_employment_terms t SET effective_to = '2026-06-30'
        FROM awcms_hr_employments e
        WHERE e.id = t.employment_id AND e.tenant_user_id = ${userId}
        RETURNING e.id
      `);

    beforeAll(async () => {
      const { users, units } = world;
      const sql = getAdminSql();
      const officeOfA = await one(
        sql`SELECT office_id AS id FROM awcms_ssk_units WHERE id = ${units.a}`
      );

      closed = await seedUnit(
        TENANT,
        await seedOffice(TENANT, "pst-x", officeOfA),
        "pustu",
        "PST-X",
        users.auditor
      );
      const head = await officerFromB(closed);

      await withTenantOrThrow(getRuntimeSql(), TENANT, async (tx) => {
        const writes = async (title: string) =>
          draft(tx, users.empA1, closed, { title });
        const planned = await writes("Contoh sebelum unitnya ditutup");
        const proposal = await move(
          tx,
          users.empA1,
          "ssk.agendas.update",
          planned,
          "propose"
        );

        if (proposal.outcome !== "ok") throw new Error(proposal.outcome);
        const decision = await move(
          tx,
          head,
          "ssk.agendas.approve",
          proposal.agenda,
          "confirm"
        );

        if (decision.outcome !== "ok") throw new Error(decision.outcome);
        confirmed = planned.id;
        left = (await writes("Contoh draf yang tertinggal")).id;
      });
      await sql`
        UPDATE awcms_ssk_units SET status = 'inactive' WHERE id = ${closed}
      `;
    });

    test("TST-001-3, TST-006-3: they are the active units where the writer works and below it", async () => {
      const { users, units } = world;
      const works = ["ssk_pegawai", "ssk_pejabat"] as const;
      const writers: [string, string[]][] = [
        [users.empA1, [units.a, units.belowA]],
        [users.headSelfA, [units.a, units.belowA]],
        // Heading unit A does not make somebody write for it.
        [await officerFromB(units.a, {}, works), [units.b]],
        // An auditor reads every unit, also when they work in one.
        [
          await officerFromB(units.b, {}, ["ssk_pegawai", "ssk_auditor"]),
          [units.b]
        ],
        // Neither role writes an agenda or a duty order.
        [users.headA, []],
        [users.auditor, []]
      ];

      await rolledBack(TENANT, async (tx) => {
        for (const [writer, offered] of writers) {
          for (const what of WHAT) {
            expect(await read(tx, writer, what)).toEqual([...offered].sort());
          }
        }
        // What they read is wider, and has the closed unit in it.
        expect(await read(tx, users.empA1, null)).toEqual(
          [units.a, units.belowA, closed].sort()
        );
      });
    });

    test("TST-001-4, TST-006-4: a writer who works in no unit, or in a closed one, is offered none", async () => {
      const { users, units } = world;
      const unregistered = await seedUser(TENANT, "Pegawai Contoh 06");
      const former = await seedUser(TENANT, "Pegawai Contoh 07");

      await seedMember(
        TENANT,
        unregistered,
        await seedOffice(TENANT, "gudang", null),
        ["ssk_pegawai"],
        "99500020"
      );
      await seedMember(
        TENANT,
        former,
        world.officeB,
        ["ssk_pegawai"],
        "99500021"
      );
      await leaves(former);

      await rolledBack(TENANT, async (tx) => {
        for (const what of WHAT) {
          expect(await read(tx, unregistered, what)).toEqual([]);
          expect(await read(tx, former, what)).toEqual([]);
          // Unit C was closed down.
          expect(await read(tx, users.empC, what)).toEqual([]);
        }
        expect(await read(tx, users.empC, null)).toEqual([units.c]);
      });
    });

    test("TST-001-5: a draft keeps its unit when the unit is closed or its creator moves, and moves to a unit that is offered", async () => {
      const { units } = world;
      const mover = await seedUser(TENANT, "Pegawai Contoh 08");
      const officeOfA = await one(
        getAdminSql()`SELECT office_id AS id FROM awcms_ssk_units WHERE id = ${units.a}`
      );

      await seedMember(TENANT, mover, officeOfA, ["ssk_pegawai"], "99500022");
      const before = await withTenantOrThrow(getRuntimeSql(), TENANT, (tx) =>
        draft(tx, mover, units.a, { title: "Contoh sebelum pindah" })
      );

      await getAdminSql()`
        INSERT INTO awcms_hr_employment_terms
          (tenant_id, employment_id, office_id, employment_type, status, effective_from)
        VALUES (${TENANT}, ${await leaves(mover)}, ${world.officeB}, 'permanent', 'active', '2026-07-01')
      `;
      await rolledBack(TENANT, async (tx) => {
        const save = async (
          writer: string,
          agendaId: string,
          unitId: string,
          rowVersion: number
        ) =>
          updateAgenda(
            tx,
            await enter(tx, writer, "ssk.agendas.update"),
            agendaId,
            bodyFor(unitId, { title: "Contoh judul baru", rowVersion })
          );

        expect(await read(tx, mover, "agenda")).toEqual([units.b]);
        expect(await save(mover, before.id, units.a, 1)).toMatchObject({
          outcome: "ok",
          agenda: { title: "Contoh judul baru", unit: { id: units.a } }
        });
        expect(await save(mover, before.id, units.b, 2)).toMatchObject({
          outcome: "ok",
          agenda: { unit: { id: units.b } }
        });
        // The one that was left in the closed unit.
        expect(await save(world.users.empA1, left, closed, 1)).toMatchObject({
          outcome: "ok",
          agenda: { unit: { id: closed }, unitActive: false }
        });
      });
    });

    test("TST-005-6: an agenda says when its unit is no longer active, and no duty order comes of it", async () => {
      const { empA1 } = world.users;

      await rolledBack(TENANT, async (tx) => {
        const ctx = await enter(tx, empA1, "ssk.agendas.read");
        const { items } = await listAgendas(
          tx,
          ctx,
          { status: null, from: null, to: null, search: "Contoh", limit: 50 },
          null
        );
        const inClosed = items.filter(({ unit }) => unit.id === closed);

        expect(inClosed.map(({ id }) => id).sort()).toEqual(
          [confirmed, left].sort()
        );
        expect(items.length).toBeGreaterThan(inClosed.length);
        for (const { unit, unitActive } of items) {
          expect(unitActive).toBe(unit.id !== closed);
        }
        expect(await getAgendaInScope(tx, ctx, confirmed)).toMatchObject({
          status: "confirmed",
          mayCreateDutyOrder: true,
          unitActive: false
        });
        expect(
          await createDutyOrder(
            tx,
            await enter(tx, empA1, "ssk.duty_orders.create"),
            { unitId: closed, agendaId: confirmed, title: null }
          )
        ).toMatchObject({
          outcome: "invalid",
          fields: [{ field: "unitId", message: "Unit tidak aktif." }]
        });
      });
    });
  });

  // --- ALG-001: the table refuses what the API would ----------------------------------------------

  describe("the state machine on the table (ALG-001)", () => {
    test("a proposed agenda keeps its content", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);

        await enter(tx, world.users.empA1, "ssk.agendas.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET title = 'Judul diganti diam-diam', row_version = row_version + 1
            WHERE id = ${agenda.id}::uuid
          `,
          /\[AGENDA_NOT_DRAFT\]/
        );

        const ctx = await enter(tx, world.users.empA1, "ssk.agendas.update");
        const viaApp = await updateAgenda(
          tx,
          ctx,
          agenda.id,
          bodyFor(world.units.a, { rowVersion: agenda.rowVersion })
        );

        expect(viaApp.outcome).toBe("state_conflict");
      });
    });

    test("a draft cannot jump to confirmed, and a row cannot change its identity or skip a version", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a);

        await enter(tx, world.users.empA1, "ssk.agendas.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'confirmed', row_version = row_version + 1
            WHERE id = ${created.id}::uuid
          `,
          /\[INVALID_TRANSITION\]/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas SET created_by = ${world.users.empA2}
            WHERE id = ${created.id}::uuid
          `,
          /\[AGENDA_IMMUTABLE\]/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas SET location_text = 'Lokasi baru'
            WHERE id = ${created.id}::uuid
          `,
          /\[ROW_VERSION\]/
        );
      });
    });

    test("a status change does not change the content in the same statement", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a);

        await enter(tx, world.users.empA1, "ssk.agendas.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'proposed', title = 'Judul lain lagi', row_version = row_version + 1
            WHERE id = ${created.id}::uuid
          `,
          /\[AGENDA_NOT_DRAFT\]/
        );
      });
    });

    test("a cancelled agenda never changes again", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a);
        const cancelled = await move(
          tx,
          world.users.empA1,
          "ssk.agendas.cancel",
          created,
          "cancel",
          REASON
        );

        expect(cancelled.outcome).toBe("ok");

        await enter(tx, world.users.empA1, "ssk.agendas.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'draft', row_version = row_version + 1
            WHERE id = ${created.id}::uuid
          `,
          /\[AGENDA_FINAL\]/
        );

        const again = await move(
          tx,
          world.users.empA1,
          "ssk.agendas.cancel",
          cancelled.outcome === "ok" ? cancelled.agenda : created,
          "cancel",
          REASON
        );

        expect(again.outcome).toBe("state_conflict");
      });
    });

    test("a confirmed agenda is completed only after its end time", async () => {
      await rolledBack(TENANT, async (tx) => {
        const created = await draft(tx, world.users.empA1, world.units.a, {
          startsAt: "2099-02-08T01:00:00.000Z",
          endsAt: "2099-02-08T09:00:00.000Z"
        });
        const prop = await move(
          tx,
          world.users.empA1,
          "ssk.agendas.update",
          created,
          "propose"
        );

        if (prop.outcome !== "ok") {
          throw new Error("propose refused");
        }

        const conf = await move(
          tx,
          world.users.headA,
          "ssk.agendas.approve",
          prop.agenda,
          "confirm"
        );

        expect(conf.outcome).toBe("ok");

        await enter(tx, world.users.empA1, "ssk.agendas.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agendas
            SET status = 'completed', row_version = row_version + 1
            WHERE id = ${created.id}::uuid
          `,
          /\[NOT_ENDED\]/
        );
      });
    });

    test("the history is append-only for the runtime role, and a stranger cannot write into it", async () => {
      await rolledBack(TENANT, async (tx) => {
        const agenda = await proposed(tx);

        await enter(tx, world.users.empA1, "ssk.agendas.update");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_agenda_events SET reason = 'diubah'
            WHERE agenda_id = ${agenda.id}::uuid
          `,
          /permission denied|append|42501/i
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            DELETE FROM awcms_ssk_agenda_events WHERE agenda_id = ${agenda.id}::uuid
          `,
          /permission denied|append|42501/i
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_agenda_events
              (tenant_id, agenda_id, from_status, to_status, created_by)
            VALUES (${TENANT}, ${agenda.id}::uuid, 'draft', 'proposed', ${world.users.empA2})
          `,
          /row-level security|42501/i
        );
      });
    });

    test("a writer with no actor context cannot write an agenda at all", async () => {
      await rolledBack(TENANT, async (tx) => {
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_agendas
              (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
            VALUES (${TENANT}, ${world.units.a}, 'Kegiatan Contoh', '2027-02-08T01:00:00Z',
                    '2027-02-08T09:00:00Z', 'Lokasi Contoh', ${world.users.empA1})
          `,
          /row-level security|42501|UNIT_INACTIVE/i
        );
      });
    });
  });
});
