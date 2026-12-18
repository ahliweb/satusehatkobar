/**
 * The first-units bootstrap of Satu Sehat Kobar (issue S1/26), against an ephemeral,
 * fully migrated database with FORCE row level security in force.
 *
 * It proves what the runbook relies on:
 *   - the bootstrap needs the owner connection: the application role and an owner that
 *     bypasses nothing are refused before any write;
 *   - a dry run reports exactly what an apply would do and writes nothing, not even an
 *     audit row;
 *   - an apply creates the offices and units with the derived level, institution and
 *     office type, and one audit row of codes and counts only (no name, no letter code);
 *   - idempotent: a second apply of the same plan writes nothing;
 *   - all or nothing: a conflict (a taken letter code, a unit of another kind on the same
 *     office, an office under another parent) refuses the whole plan, writes nothing and
 *     is audited;
 *   - an existing office with no unit gets the unit attached, and nothing is overwritten;
 *   - the first institution administrator gets the role and exactly the permissions of the
 *     spec, and with an employment in the dinas that user can then create a unit through
 *     the same code the API runs, which was impossible before;
 *   - another tenant's rows are never touched and its codes never conflict.
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
 */
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test
} from "bun:test";

import {
  appRoleActivated,
  getAdminSql,
  getAppRoleSql,
  getOwnerSql,
  getRuntimeSql,
  integrationEnabled,
  resetDatabase,
  setupIntegrationDatabase,
  teardownIntegrationDatabase
} from "./harness";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  BootstrapError,
  runBootstrap,
  type BootstrapReport
} from "../../src/modules/ssk/application/bootstrap";
import { enterSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import { createUnit } from "../../src/modules/ssk/application/unit-directory";
import {
  INSTITUTION_ADMIN_ROLE_CODE,
  institutionAdminPermissionKeys,
  parseBootstrapPlan,
  type BootstrapPlan
} from "../../src/modules/ssk/domain/bootstrap-plan";

const suite = integrationEnabled ? describe : describe.skip;

const TENANT_A = "a1920000-0000-4000-8000-0000000000c1";
const TENANT_B = "a1920000-0000-4000-8000-0000000000c2";

let counter = 0;
let operatorA = "";
let adminA = "";

class Rollback extends Error {}

async function one(rows: Promise<unknown>): Promise<string> {
  return ((await rows) as { id: string }[])[0]!.id;
}

async function seedTenant(id: string, code: string, status = "active") {
  await getAdminSql()`
    INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
    VALUES (${id}, ${code}, ${`${code} Name`}, ${`${code} Legal`}, ${status}, 'en', 'light')
  `;
}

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
    VALUES (${tenantId}, ${profileId}, ${`bs-${counter}@example.test`}, 'x')
    RETURNING id
  `);

  return one(sql`
    INSERT INTO awcms_tenant_users (tenant_id, identity_id)
    VALUES (${tenantId}, ${identityId})
    RETURNING id
  `);
}

async function employ(tenantId: string, userId: string, officeId: string) {
  const sql = getAdminSql();
  const profile = (await sql`
    SELECT i.profile_id AS id FROM awcms_tenant_users tu
    JOIN awcms_identities i ON i.id = tu.identity_id
    WHERE tu.id = ${userId}
  `) as { id: string }[];
  counter += 1;
  const employment = await one(sql`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on, tenant_user_id)
    VALUES (${tenantId}, ${profile[0]!.id}, ${`99000000${counter}`}, '2026-01-01', ${userId})
    RETURNING id
  `);

  await sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${tenantId}, ${employment}, ${officeId}, 'permanent', 'active', '2026-01-01', 'Pengelola Contoh')
  `;
}

function plan(overrides: Partial<BootstrapPlan> = {}): BootstrapPlan {
  const parsed = parseBootstrapPlan({
    tenantCode: "bs-a",
    recordedBy: operatorA,
    units: [
      {
        key: "dinas",
        kind: "dinas",
        officeCode: "DINAS-CONTOH",
        name: "Dinas Contoh Nol Satu",
        letterCode: "DNS-CTH",
        parent: null
      },
      {
        key: "lab",
        kind: "laboratorium_kesehatan",
        officeCode: "UPTD-LAB-CONTOH",
        name: "UPTD Laboratorium Contoh",
        letterCode: "LAB-CTH",
        parent: "dinas"
      },
      {
        key: "pkm1",
        kind: "puskesmas",
        officeCode: "PKM-CONTOH-01",
        name: "Puskesmas Contoh Satu",
        letterCode: "PKM-CTH-01",
        parent: "dinas"
      }
    ]
  });

  if (!parsed.ok) {
    throw new Error(`fixture plan refused: ${parsed.errors.join("; ")}`);
  }

  return { ...parsed.plan, ...overrides };
}

async function count(table: string, tenantId = TENANT_A): Promise<number> {
  const rows = (await getAdminSql().unsafe(
    `SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = '${tenantId}'`
  )) as { n: number }[];

  return rows[0]!.n;
}

async function auditRows(tenantId = TENANT_A) {
  return (await getAdminSql()`
    SELECT action, severity, attributes FROM awcms_audit_events
    WHERE tenant_id = ${tenantId} AND module_key = 'ssk' AND action LIKE 'ssk.bootstrap.%'
    ORDER BY created_at, id
  `) as {
    action: string;
    severity: string;
    attributes: Record<string, unknown>;
  }[];
}

async function run(
  apply: boolean,
  value: BootstrapPlan = plan()
): Promise<BootstrapReport> {
  return runBootstrap(getAdminSql(), value, { apply });
}

suite("ssk bootstrap of the first units", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
  });

  beforeEach(async () => {
    await resetDatabase();
    await seedTenant(TENANT_A, "bs-a");
    await seedTenant(TENANT_B, "bs-b");
    operatorA = await seedUser(TENANT_A, "Operator Contoh 01");
    adminA = await seedUser(TENANT_A, "Admin Contoh 01");
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  test("refuses a connection that cannot write the units, before any write", async () => {
    const wrong = [getOwnerSql()];

    if (appRoleActivated) {
      wrong.push(getAppRoleSql());
    }

    for (const sql of wrong) {
      const error = await runBootstrap(sql, plan(), { apply: true }).catch(
        (caught: unknown) => caught
      );

      expect(error).toBeInstanceOf(BootstrapError);
      expect((error as BootstrapError).code).toBe("wrong_connection");
    }

    expect(await count("awcms_ssk_units")).toBe(0);
    expect(await count("awcms_offices")).toBe(0);
  });

  test("refuses an unknown tenant and an inactive tenant", async () => {
    await seedTenant(
      "a1920000-0000-4000-8000-0000000000c3",
      "bs-off",
      "suspended"
    );

    const unknown = await run(false, { ...plan(), tenantCode: "nobody" }).catch(
      (caught: unknown) => caught
    );
    const inactive = await run(false, {
      ...plan(),
      tenantCode: "bs-off"
    }).catch((caught: unknown) => caught);

    expect((unknown as BootstrapError).code).toBe("tenant_not_found");
    expect((inactive as BootstrapError).code).toBe("tenant_not_active");
  });

  test("a dry run says what an apply would do and writes nothing at all", async () => {
    const report = await run(false);

    expect(report.mode).toBe("dry_run");
    expect(report.conflicts).toEqual([]);
    expect(report.units.map((u) => [u.key, u.action])).toEqual([
      ["dinas", "create"],
      ["lab", "create"],
      ["pkm1", "create"]
    ]);
    expect(report.counts.created).toBe(3);
    expect(await count("awcms_ssk_units")).toBe(0);
    expect(await count("awcms_offices")).toBe(0);
    expect(await auditRows()).toEqual([]);
  });

  test("an apply writes the offices and units with the derived level, institution and type", async () => {
    const report = await run(true);

    expect(report.mode).toBe("apply");
    expect(report.counts).toEqual({
      created: 3,
      attached: 0,
      unchanged: 0,
      written: 6
    });

    const rows = (await getAdminSql()`
      SELECT u.unit_kind, u.org_level, u.letter_code, u.status,
             o.office_code, o.office_type, p.office_code AS parent_code,
             (u.institution_office_id = u.office_id) AS is_institution
      FROM awcms_ssk_units u
      JOIN awcms_offices o ON o.tenant_id = u.tenant_id AND o.id = u.office_id
      LEFT JOIN awcms_offices p ON p.tenant_id = o.tenant_id AND p.id = o.parent_office_id
      WHERE u.tenant_id = ${TENANT_A}
      ORDER BY o.office_code
    `) as Record<string, unknown>[];

    expect(rows).toEqual(
      [
        {
          unit_kind: "puskesmas",
          org_level: "puskesmas",
          letter_code: "PKM-CTH-01",
          status: "active",
          office_code: "PKM-CONTOH-01",
          office_type: "branch",
          parent_code: "DINAS-CONTOH",
          is_institution: true
        },
        {
          unit_kind: "dinas",
          org_level: "dinas",
          letter_code: "DNS-CTH",
          status: "active",
          office_code: "DINAS-CONTOH",
          office_type: "head_office",
          parent_code: null,
          is_institution: true
        },
        {
          unit_kind: "laboratorium_kesehatan",
          org_level: "uptd",
          letter_code: "LAB-CTH",
          status: "active",
          office_code: "UPTD-LAB-CONTOH",
          office_type: "branch",
          parent_code: "DINAS-CONTOH",
          is_institution: true
        }
      ].sort((a, b) =>
        String(a.office_code).localeCompare(String(b.office_code))
      )
    );
  });

  test("one audit row, codes and counts only: no name, letter code or id", async () => {
    await run(true);

    const rows = await auditRows();

    expect(rows).toHaveLength(1);
    expect(rows[0]!.action).toBe("ssk.bootstrap.applied");
    expect(rows[0]!.severity).toBe("info");
    expect(rows[0]!.attributes).toEqual({
      operationId: "sskBootstrap",
      status: "applied",
      count: 6
    });

    const text = JSON.stringify(rows);

    for (const secret of [
      "Dinas Contoh",
      "DNS-CTH",
      "PKM-CONTOH",
      operatorA,
      adminA
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  test("idempotent: a second apply of the same plan writes nothing", async () => {
    await run(true);

    const unitsBefore = await count("awcms_ssk_units");
    const officesBefore = await count("awcms_offices");
    const second = await run(true);

    expect(second.units.map((u) => u.action)).toEqual([
      "unchanged",
      "unchanged",
      "unchanged"
    ]);
    expect(second.counts.written).toBe(0);
    expect(await count("awcms_ssk_units")).toBe(unitsBefore);
    expect(await count("awcms_offices")).toBe(officesBefore);
    expect((await auditRows()).map((r) => r.attributes.count)).toEqual([6, 0]);
  });

  test("a conflict refuses the whole plan, writes nothing and is audited", async () => {
    await run(true);

    const base = plan();
    const cases: [string, BootstrapPlan][] = [
      [
        "letter_code_taken",
        {
          ...base,
          units: [
            ...base.units,
            {
              key: "pkm2",
              kind: "puskesmas",
              officeCode: "PKM-CONTOH-02",
              name: "Puskesmas Contoh Dua",
              letterCode: "PKM-CTH-01",
              parent: "dinas"
            }
          ]
        }
      ],
      [
        "unit_differs",
        {
          ...base,
          units: base.units.map((u) =>
            u.key === "pkm1" ? { ...u, kind: "rumah_sakit" } : u
          )
        }
      ]
    ];

    for (const [code, value] of cases) {
      const unitsBefore = await count("awcms_ssk_units");
      const officesBefore = await count("awcms_offices");
      // A case that the pure plan check already refuses is not a database conflict.
      const checked = parseBootstrapPlan(JSON.parse(JSON.stringify(value)));
      const effective = checked.ok ? checked.plan : value;
      const report = await run(true, effective);

      expect(report.conflicts).toContain(code as never);
      expect(await count("awcms_ssk_units")).toBe(unitsBefore);
      expect(await count("awcms_offices")).toBe(officesBefore);
    }

    const refused = (await auditRows()).filter(
      (r) => r.action === "ssk.bootstrap.refused"
    );

    expect(refused.length).toBeGreaterThanOrEqual(2);
    expect(refused.every((r) => r.severity === "warning")).toBe(true);
    expect(refused[0]!.attributes).toMatchObject({
      operationId: "sskBootstrap",
      status: "refused"
    });
  });

  test("an existing office under another parent is a conflict, never moved", async () => {
    await getAdminSql()`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, office_type)
      VALUES (${TENANT_A}, 'PKM-CONTOH-01', 'Kantor Tanpa Induk Contoh', 'head_office')
    `;

    const report = await run(true);

    expect(report.conflicts).toEqual(["office_parent_mismatch"]);
    expect(report.units.find((u) => u.key === "pkm1")).toMatchObject({
      action: "conflict",
      reason: "office_parent_mismatch"
    });
    expect(await count("awcms_ssk_units")).toBe(0);

    const parent = (await getAdminSql()`
      SELECT parent_office_id FROM awcms_offices
      WHERE tenant_id = ${TENANT_A} AND office_code = 'PKM-CONTOH-01'
    `) as { parent_office_id: string | null }[];

    expect(parent[0]!.parent_office_id).toBeNull();
  });

  test("a conflict later in the plan rolls back what an earlier unit wrote", async () => {
    await getAdminSql()`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, office_type)
      VALUES (${TENANT_A}, 'OTHER-HEAD', 'Kantor Lain Contoh', 'head_office')
    `;
    const other = await one(
      getAdminSql()`SELECT id FROM awcms_offices WHERE tenant_id = ${TENANT_A} AND office_code = 'OTHER-HEAD'`
    );

    await getAdminSql()`
      INSERT INTO awcms_ssk_units
        (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
      VALUES (${TENANT_A}, ${other}, ${other}, 'dinas', 'dinas', 'DNS-CTH', ${operatorA})
    `;

    const unitsBefore = await count("awcms_ssk_units");
    const officesBefore = await count("awcms_offices");
    const report = await run(true);

    expect(report.conflicts).toContain("letter_code_taken");
    expect(await count("awcms_ssk_units")).toBe(unitsBefore);
    expect(await count("awcms_offices")).toBe(officesBefore);
  });

  test("an existing office with no unit gets the unit attached; nothing is overwritten", async () => {
    await run(true);

    const sql = getAdminSql();
    const dinasOffice = await one(
      sql`SELECT id FROM awcms_offices WHERE tenant_id = ${TENANT_A} AND office_code = 'DINAS-CONTOH'`
    );

    await sql`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, office_type, parent_office_id)
      VALUES (${TENANT_A}, 'PKM-CONTOH-09', 'Nama Dari Admin HR', 'branch', ${dinasOffice})
    `;

    const base = plan();
    const report = await run(true, {
      ...base,
      units: [
        ...base.units,
        {
          key: "pkm9",
          kind: "puskesmas",
          officeCode: "PKM-CONTOH-09",
          name: "Nama Dalam Rencana",
          letterCode: "PKM-CTH-09",
          parent: "dinas"
        }
      ]
    });

    expect(report.units.find((u) => u.key === "pkm9")?.action).toBe("attach");
    expect(report.counts).toMatchObject({ attached: 1, written: 1 });

    const name = (await sql`
      SELECT office_name FROM awcms_offices
      WHERE tenant_id = ${TENANT_A} AND office_code = 'PKM-CONTOH-09'
    `) as { office_name: string }[];

    expect(name[0]!.office_name).toBe("Nama Dari Admin HR");
  });

  test("another tenant is never touched and never conflicts", async () => {
    await getAdminSql()`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, office_type)
      VALUES (${TENANT_B}, 'DINAS-CONTOH', 'Kantor Tenant Lain', 'head_office')
    `;

    const report = await run(true);
    const rows = (await getAdminSql()`
      SELECT office_name FROM awcms_offices
      WHERE tenant_id = ${TENANT_B} AND office_code = 'DINAS-CONTOH'
    `) as { office_name: string }[];

    expect(report.conflicts).toEqual([]);
    expect(rows).toEqual([{ office_name: "Kantor Tenant Lain" }]);
    expect(await count("awcms_ssk_units", TENANT_B)).toBe(0);
    expect(await auditRows(TENANT_B)).toEqual([]);
  });

  test("a recorder or administrator that is not a user of the tenant is refused", async () => {
    const foreign = await seedUser(TENANT_B, "Pengguna Tenant Lain");
    const noRecorder = await run(true, { ...plan(), recordedBy: foreign });
    const noAdmin = await run(true, {
      ...plan(),
      institutionAdmin: { tenantUserId: foreign }
    });

    expect(noRecorder.conflicts).toEqual(["recorded_by_not_found"]);
    expect(noAdmin.conflicts).toEqual(["admin_user_not_found"]);
    expect(await count("awcms_ssk_units")).toBe(0);
    expect(await count("awcms_roles")).toBe(0);
  });

  test("the first administrator gets the role and exactly the permissions of the spec", async () => {
    const withAdmin = { ...plan(), institutionAdmin: { tenantUserId: adminA } };
    const dry = await run(false, withAdmin);

    expect(dry.admin).toMatchObject({ roleCreated: true, assigned: true });
    expect(await count("awcms_roles")).toBe(0);

    const first = await run(true, withAdmin);
    const expectedKeys = institutionAdminPermissionKeys();

    expect(first.admin).toMatchObject({
      requested: true,
      roleCreated: true,
      permissionsGranted: expectedKeys.length,
      assigned: true,
      employedInUnit: false
    });

    const granted = (await getAdminSql()`
      SELECT p.module_key || '.' || p.activity_code || '.' || p.action AS key
      FROM awcms_roles r
      JOIN awcms_role_permissions rp ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id
      JOIN awcms_permissions p ON p.id = rp.permission_id
      WHERE r.tenant_id = ${TENANT_A} AND r.role_code = ${INSTITUTION_ADMIN_ROLE_CODE}
    `) as { key: string }[];

    expect(granted.map((g) => g.key).sort()).toEqual([...expectedKeys].sort());

    const again = await run(true, withAdmin);

    expect(again.admin).toMatchObject({
      roleCreated: false,
      permissionsGranted: 0,
      assigned: false
    });
    expect(await count("awcms_roles")).toBe(1);
    expect(await count("awcms_access_policies")).toBe(1);

    // The grant went through the owner's writer, so its lifecycle event exists too, and the
    // office, role and permission writes left the owners' own audit rows.
    expect(await count("awcms_access_policy_events")).toBe(1);

    const ownerAudit = (await getAdminSql()`
      SELECT module_key, resource_type, count(*)::int AS n
      FROM awcms_audit_events
      WHERE tenant_id = ${TENANT_A} AND module_key IN ('tenant_admin', 'identity_access')
      GROUP BY module_key, resource_type
      ORDER BY module_key, resource_type
    `) as { module_key: string; resource_type: string; n: number }[];

    expect(ownerAudit.find((r) => r.module_key === "tenant_admin")?.n).toBe(3);
    expect(ownerAudit.some((r) => r.module_key === "identity_access")).toBe(
      true
    );
  });

  test("a system role with the administrator's code is never granted: the whole plan is refused", async () => {
    await getAdminSql()`
      INSERT INTO awcms_roles (tenant_id, role_code, role_name, is_system)
      VALUES (${TENANT_A}, ${INSTITUTION_ADMIN_ROLE_CODE}, 'Peran Sistem Contoh', true)
    `;

    const report = await run(true, {
      ...plan(),
      institutionAdmin: { tenantUserId: adminA }
    });

    expect(report.conflicts).toEqual(["role_is_system"]);
    expect(report.admin).toMatchObject({
      permissionsGranted: 0,
      assigned: false
    });
    expect(await count("awcms_role_permissions")).toBe(0);
    expect(await count("awcms_access_policies")).toBe(0);
    // All or nothing: not even the units of the plan were written.
    expect(await count("awcms_ssk_units")).toBe(0);
    expect(await count("awcms_offices")).toBe(0);
  });

  test("with an employment in the dinas the administrator can create a unit through the API code, which was impossible before", async () => {
    await run(true, { ...plan(), institutionAdmin: { tenantUserId: adminA } });

    const sql = getAdminSql();
    const dinasOffice = await one(
      sql`SELECT id FROM awcms_offices WHERE tenant_id = ${TENANT_A} AND office_code = 'DINAS-CONTOH'`
    );

    await employ(TENANT_A, adminA, dinasOffice);

    const report = await run(true, {
      ...plan(),
      institutionAdmin: { tenantUserId: adminA }
    });

    expect(report.admin.employedInUnit).toBe(true);

    const bidangOffice = await one(sql`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, office_type, parent_office_id)
      VALUES (${TENANT_A}, 'BIDANG-CONTOH', 'Bidang Contoh', 'branch', ${dinasOffice})
      RETURNING id
    `);

    let outcome = "";

    try {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        const ctx = await enterSskActorContext(tx, {
          tenantId: TENANT_A,
          tenantUserId: adminA,
          permissionKey: "ssk.units.manage"
        });
        const result = await createUnit(tx, ctx, {
          officeId: bidangOffice,
          unitKind: "bidang",
          orgLevel: "dinas",
          letterCode: "BDG-CTH"
        });

        outcome = result.outcome;
        throw new Rollback("rollback");
      });
    } catch (error) {
      if (!(error instanceof Rollback)) {
        throw error;
      }
    }

    expect(outcome).toBe("ok");
  });

  test("a user with no role cannot create the same unit: the role is what opens it", async () => {
    await run(true);

    const sql = getAdminSql();
    const dinasOffice = await one(
      sql`SELECT id FROM awcms_offices WHERE tenant_id = ${TENANT_A} AND office_code = 'DINAS-CONTOH'`
    );

    await employ(TENANT_A, adminA, dinasOffice);

    const bidangOffice = await one(sql`
      INSERT INTO awcms_offices (tenant_id, office_code, office_name, office_type, parent_office_id)
      VALUES (${TENANT_A}, 'BIDANG-CONTOH', 'Bidang Contoh', 'branch', ${dinasOffice})
      RETURNING id
    `);
    let outcome = "";

    try {
      await withTenantOrThrow(getRuntimeSql(), TENANT_A, async (tx) => {
        const ctx = await enterSskActorContext(tx, {
          tenantId: TENANT_A,
          tenantUserId: adminA,
          permissionKey: "ssk.units.manage"
        });
        const result = await createUnit(tx, ctx, {
          officeId: bidangOffice,
          unitKind: "bidang",
          orgLevel: "dinas",
          letterCode: "BDG-CTH"
        });

        outcome = result.outcome;
        throw new Rollback("rollback");
      });
    } catch (error) {
      if (!(error instanceof Rollback)) {
        throw error;
      }
    }

    expect(outcome).toBe("scope_denied");
  });
});
