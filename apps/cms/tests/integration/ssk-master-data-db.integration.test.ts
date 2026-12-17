/**
 * The master data rules of S1/03 as the database enforces them, against a real
 * PostgreSQL, as the least-privilege runtime role with FORCE RLS in force
 * (sql/9004, sql/9005). WORLD-1 of the harness. The API tests in
 * `ssk-master-data-api.integration.test.ts` prove the same rules through the
 * routes; here a writer that skips the API meets the second layer.
 *
 *   TST-031-2  two definitive terms of one office in one unit cannot overlap
 *              (exclusion constraint), and `effectiveTo` is exclusive.
 *   TST-038-1  a unit's level and institution are derived from its parent.
 *   TST-038-2  a kind under a parent kind the spec does not allow is refused, with
 *              the allowed kinds in the error detail.
 *   TST-039-2  one village belongs to one puskesmas, in the table itself.
 *   RLS        the write scope of units, office holders and work areas follows the
 *              actor's scope: cross-unit and cross-institution writes are refused;
 *              a connection with no actor writes nothing.
 *   Parity     the SQL function `awcms_ssk_unit_kind_rules()` equals the TypeScript
 *              constant (and so the spec, which `ssk-organization.test.ts` pins).
 *
 * Synthetic data only. Gated on `DATABASE_URL` (harness section Gating).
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
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { enterSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import { SSK_UNIT_KINDS } from "../../src/modules/ssk/domain/organization";

const suite = integrationEnabled ? describe : describe.skip;

const TENANT = "a1790000-0000-4000-8000-00000000000a";
const OTHER_TENANT = "a1790000-0000-4000-8000-00000000000b";

/** Pins WHY the database refused, so a test cannot pass on an unrelated failure. */
async function assertRejected(
  promise: Promise<unknown>,
  expected: RegExp
): Promise<void> {
  const error = await assertRejectedByDatabase(promise, String(expected));
  resetDatabaseCircuitBreakerForTests();
  const text = `${error.message} ${String((error as { errno?: unknown }).errno ?? "")} ${String((error as { detail?: unknown }).detail ?? "")}`;
  expect(text).toMatch(expected);
}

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

/** A statement inside a transaction whose failure must not abort the rest. */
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
    // A refusal is the expected outcome here; it must not trip the breaker for the next test.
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
    VALUES (${tenantId}, ${profileId}, ${`md-${counter}@example.test`}, 'x')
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

async function seedAdmin(
  tenantId: string,
  userId: string,
  officeId: string,
  roleCode: string,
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

type World = {
  users: {
    dinasAdmin: string;
    pkmAdmin: string;
    holder: string;
    other: string;
    bUser: string;
  };
  offices: Record<
    | "d0"
    | "bid"
    | "pkm1"
    | "pkm2"
    | "pustu1"
    | "pustuNew"
    | "bidNew"
    | "labChild"
    | "b0",
    string
  >;
  units: Record<"d0" | "bid" | "pkm1" | "pkm2" | "pustu1" | "b0", string>;
  holders: { definitive: string };
};

let world: World;

async function seedWorld(): Promise<World> {
  const sql = getAdminSql();

  for (const [id, code] of [
    [TENANT, "ssk-md-a"],
    [OTHER_TENANT, "ssk-md-b"]
  ] as const) {
    await sql`
      INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
      VALUES (${id}, ${code}, ${`${code} Name`}, ${`${code} Legal`}, 'active', 'en', 'light')
      ON CONFLICT (id) DO NOTHING
    `;
  }

  const dinasAdmin = await seedUser(TENANT, "Admin Contoh 01");
  const pkmAdmin = await seedUser(TENANT, "Admin Contoh 02");
  const holder = await seedUser(TENANT, "Pejabat Contoh 01");
  const other = await seedUser(TENANT, "Pejabat Contoh 02");
  const bUser = await seedUser(OTHER_TENANT, "Pegawai Contoh 09");

  const d0 = await seedOffice(TENANT, "d0", null);
  const bid = await seedOffice(TENANT, "bid", d0);
  const pkm1 = await seedOffice(TENANT, "pkm1", d0);
  const pkm2 = await seedOffice(TENANT, "pkm2", d0);
  const pustu1 = await seedOffice(TENANT, "pustu1", pkm1);
  const pustuNew = await seedOffice(TENANT, "pustunew", pkm1);
  const bidNew = await seedOffice(TENANT, "bidnew", d0);
  const labChild = await seedOffice(TENANT, "labchild", pkm2);
  const b0 = await seedOffice(OTHER_TENANT, "b0", null);

  const units = {
    d0: await seedUnit(TENANT, d0, "dinas", "DNS", dinasAdmin),
    bid: await seedUnit(TENANT, bid, "bidang", "BID", dinasAdmin),
    pkm1: await seedUnit(TENANT, pkm1, "puskesmas", "PKM-1", dinasAdmin),
    pkm2: await seedUnit(TENANT, pkm2, "puskesmas", "PKM-2", dinasAdmin),
    pustu1: await seedUnit(TENANT, pustu1, "pustu", "PST-1", dinasAdmin),
    b0: await seedUnit(OTHER_TENANT, b0, "dinas", "B0", bUser)
  };

  await seedAdmin(TENANT, dinasAdmin, d0, "ssk_admin_lembaga", "99300001");
  await seedAdmin(TENANT, pkmAdmin, pkm1, "ssk_admin_lembaga", "99300002");

  const definitive = await one(sql`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES (${TENANT}, ${units.bid}, 'unit_head', ${holder}, 'definitive', 'SK Contoh 01',
            '2027-01-01T00:00:00Z', '2027-06-01T00:00:00Z', ${dinasAdmin})
    RETURNING id
  `);

  return {
    users: { dinasAdmin, pkmAdmin, holder, other, bUser },
    offices: { d0, bid, pkm1, pkm2, pustu1, pustuNew, bidNew, labChild, b0 },
    units,
    holders: { definitive }
  };
}

type Perm =
  | "ssk.units.manage"
  | "ssk.office_holders.assign"
  | "ssk.office_holders.revoke"
  | "ssk.units.read";

/** Runs `fn` as an actor with the REAL actor context of `permissionKey`, rolled back after. */
function asActor<T>(
  userId: string,
  permissionKey: Perm,
  fn: (tx: Bun.TransactionSQL) => Promise<T>
): Promise<T> {
  return rolledBack(TENANT, async (tx) => {
    await enterSskActorContext(tx, {
      tenantId: TENANT,
      tenantUserId: userId,
      permissionKey
    });

    return fn(tx);
  });
}

suite("ssk master data: the database layer (WORLD-1)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedWorld();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  // --- hierarchy: TST-038 ------------------------------------------------------------------

  describe("hierarchy (ALG-007)", () => {
    test("TST-038-1: the level and the institution are derived from the kind and the parent, whatever the writer passes", async () => {
      const sql = getAdminSql();
      const unit = (await sql`
        INSERT INTO awcms_ssk_units
          (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
        VALUES (${TENANT}, ${world.offices.pustuNew}, ${world.offices.d0}, 'pustu', 'dinas', 'PST-DERIVED', ${world.users.dinasAdmin})
        RETURNING org_level, institution_office_id
      `) as { org_level: string; institution_office_id: string }[];

      expect(unit[0]).toEqual({
        org_level: "puskesmas",
        institution_office_id: world.offices.pkm1
      });

      await sql`DELETE FROM awcms_ssk_units WHERE tenant_id = ${TENANT} AND letter_code = 'PST-DERIVED'`;
    });

    test("TST-038-2: a kind under a parent kind the spec does not allow is refused, naming the allowed kinds", async () => {
      const sql = getAdminSql();

      // A pustu under a dinas: its only lawful parent is a puskesmas.
      await assertRejected(
        sql`
          INSERT INTO awcms_ssk_units
            (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
          VALUES (${TENANT}, ${world.offices.bidNew}, ${world.offices.bidNew}, 'pustu', 'puskesmas', 'PST-BAD', ${world.users.dinasAdmin})
        `,
        /PARENT_NOT_ALLOWED[\s\S]*puskesmas|puskesmas[\s\S]*PARENT_NOT_ALLOWED/
      );
      // A bidang under a puskesmas: its only lawful parent is a dinas.
      await assertRejected(
        sql`
          INSERT INTO awcms_ssk_units
            (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
          VALUES (${TENANT}, ${world.offices.labChild}, ${world.offices.labChild}, 'bidang', 'dinas', 'BID-BAD', ${world.users.dinasAdmin})
        `,
        /PARENT_NOT_ALLOWED[\s\S]*dinas|dinas[\s\S]*PARENT_NOT_ALLOWED/
      );
    });

    test("a non-top kind with no parent unit, and a top kind under a unit, are refused", async () => {
      const sql = getAdminSql();

      await assertRejected(
        sql`
          INSERT INTO awcms_ssk_units
            (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
          VALUES (${TENANT}, ${world.offices.bidNew}, ${world.offices.bidNew}, 'dinas', 'dinas', 'DNS-2', ${world.users.dinasAdmin})
        `,
        /PARENT_NOT_ALLOWED/
      );
      await assertRejected(
        sql`
          INSERT INTO awcms_ssk_units
            (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
          VALUES (${TENANT}, ${world.offices.b0}, ${world.offices.b0}, 'unit_unknown', 'dinas', 'X-1', ${world.users.bUser})
        `,
        /UNKNOWN_UNIT_KIND|violates|foreign key/
      );
    });

    test("the identity of a unit never changes: office, kind, level, institution", async () => {
      const sql = getAdminSql();

      for (const [column, value] of [
        ["unit_kind", "klaster"],
        ["org_level", "uptd"],
        ["institution_office_id", world.offices.pkm1]
      ] as const) {
        await assertRejected(
          sql.unsafe(
            `UPDATE awcms_ssk_units SET ${column} = '${value}' WHERE id = '${world.units.bid}'`
          ),
          /UNIT_IDENTITY_IMMUTABLE/
        );
      }

      // Letter code, letterhead, status and the counters stay editable.
      const rows = (await sql`
        UPDATE awcms_ssk_units SET letterhead_address = 'Alamat Contoh', row_version = row_version + 1
        WHERE id = ${world.units.bid} RETURNING row_version
      `) as { row_version: number }[];

      expect(rows[0]!.row_version).toBe(2);
      await sql`UPDATE awcms_ssk_units SET row_version = 1, letterhead_address = NULL WHERE id = ${world.units.bid}`;
    });

    test("a cyclic office tree is refused before a unit joins it", async () => {
      const sql = getAdminSql();
      const a = await seedOffice(TENANT, "cyc-a", null);
      const b = await seedOffice(TENANT, "cyc-b", a);

      await sql`UPDATE awcms_offices SET parent_office_id = ${b} WHERE id = ${a}`;
      await assertRejected(
        sql`
          INSERT INTO awcms_ssk_units
            (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
          VALUES (${TENANT}, ${a}, ${a}, 'dinas', 'dinas', 'CYC-1', ${world.users.dinasAdmin})
        `,
        /HIERARCHY_CYCLE/
      );
      await sql`UPDATE awcms_offices SET parent_office_id = NULL WHERE id = ${a}`;
    });

    test("parity: the SQL function equals the TypeScript constant (and so the spec)", async () => {
      const rows = (await getAdminSql()`
        SELECT unit_kind, org_level, is_institution, parents, service_area
        FROM awcms_ssk_unit_kind_rules()
        ORDER BY unit_kind
      `) as {
        unit_kind: string;
        org_level: string;
        is_institution: boolean;
        parents: string[];
        service_area: string;
      }[];
      const expected = SSK_UNIT_KINDS.map((kind) => ({
        unit_kind: kind.id,
        org_level: kind.orgLevel,
        is_institution: kind.isInstitution,
        parents: [...kind.parents],
        service_area: kind.serviceArea
      })).sort((a, b) => a.unit_kind.localeCompare(b.unit_kind));

      expect(rows).toEqual(expected);
    });
  });

  // --- office holders: TST-031-2 --------------------------------------------------------------

  describe("office holders (REQ-031)", () => {
    const insertHolder = (
      tx: Bun.SQL,
      values: {
        unit: string;
        user: string;
        capacity: string;
        from: string;
        to: string | null;
        by: string;
        role?: string;
      }
    ) => tx`
      INSERT INTO awcms_ssk_office_holders
        (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
         effective_from, effective_to, created_by)
      VALUES (${TENANT}, ${values.unit}, ${values.role ?? "unit_head"}, ${values.user},
              ${values.capacity}, 'SK Contoh 02', ${values.from}::timestamptz,
              ${values.to}::timestamptz, ${values.by})
    `;

    test("TST-031-2: an overlapping definitive term is refused by the database", async () => {
      await assertRejected(
        insertHolder(getAdminSql(), {
          unit: world.units.bid,
          user: world.users.other,
          capacity: "definitive",
          from: "2027-03-01T00:00:00Z",
          to: "2027-09-01T00:00:00Z",
          by: world.users.dinasAdmin
        }),
        /definitive_overlap|23P01|conflicting key/
      );
    });

    test("effectiveTo is exclusive: a term that starts exactly when the other ends does not overlap", async () => {
      await rolledBack(TENANT, async (tx) => {
        await enterSskActorContext(tx, {
          tenantId: TENANT,
          tenantUserId: world.users.dinasAdmin,
          permissionKey: "ssk.office_holders.assign"
        });
        await insertHolder(tx, {
          unit: world.units.bid,
          user: world.users.other,
          capacity: "definitive",
          from: "2027-06-01T00:00:00Z",
          to: null,
          by: world.users.dinasAdmin
        });
      });
    });

    test("Plt and Plh are not blocked by the definitive term; another office or another unit is free", async () => {
      await rolledBack(TENANT, async (tx) => {
        await enterSskActorContext(tx, {
          tenantId: TENANT,
          tenantUserId: world.users.dinasAdmin,
          permissionKey: "ssk.office_holders.assign"
        });
        await insertHolder(tx, {
          unit: world.units.bid,
          user: world.users.other,
          capacity: "acting_absent",
          from: "2027-03-03T00:00:00Z",
          to: "2027-03-08T00:00:00Z",
          by: world.users.dinasAdmin
        });
        await insertHolder(tx, {
          unit: world.units.bid,
          user: world.users.other,
          capacity: "definitive",
          role: "secretary",
          from: "2027-03-01T00:00:00Z",
          to: null,
          by: world.users.dinasAdmin
        });
        await insertHolder(tx, {
          unit: world.units.d0,
          user: world.users.other,
          capacity: "definitive",
          from: "2027-03-01T00:00:00Z",
          to: null,
          by: world.users.dinasAdmin
        });
      });
    });

    test("a revoked term stops blocking from the moment it was revoked", async () => {
      await rolledBack(TENANT, async (tx) => {
        await enterSskActorContext(tx, {
          tenantId: TENANT,
          tenantUserId: world.users.dinasAdmin,
          permissionKey: "ssk.office_holders.revoke"
        });
        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = '2027-03-01T00:00:00Z', revoke_reason = 'Alasan contoh yang cukup'
          WHERE id = ${world.holders.definitive}
        `;
        await insertHolder(tx, {
          unit: world.units.bid,
          user: world.users.other,
          capacity: "definitive",
          from: "2027-03-01T00:00:00Z",
          to: "2027-04-01T00:00:00Z",
          by: world.users.dinasAdmin
        });
        // Before the revocation it still blocks.
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertHolder(sp, {
              unit: world.units.bid,
              user: world.users.other,
              capacity: "definitive",
              from: "2027-02-01T00:00:00Z",
              to: "2027-04-01T00:00:00Z",
              by: world.users.dinasAdmin
            }),
          /definitive_overlap|23P01|conflicting key/
        );
      });
    });

    test("a term is written once and only ever ends: other columns are immutable, an ended term never reopens", async () => {
      const sql = getAdminSql();

      for (const set of [
        "decree_ref = 'SK Lain'",
        "effective_to = '2027-12-01T00:00:00Z'",
        "tenant_user_id = '" + world.users.other + "'",
        "capacity = 'acting_absent'"
      ]) {
        await assertRejected(
          sql.unsafe(
            `UPDATE awcms_ssk_office_holders SET ${set} WHERE id = '${world.holders.definitive}'`
          ),
          /HOLDER_IMMUTABLE/
        );
      }

      await rolledBack(TENANT, async (tx) => {
        await tx`SELECT set_config('ssk.actor_id', ${world.users.dinasAdmin}, true), set_config('ssk.scope_all', 'on', true)`;
        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Alasan contoh yang cukup'
          WHERE id = ${world.holders.definitive}
        `;
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_office_holders SET revoked_at = NULL, revoke_reason = NULL
            WHERE id = ${world.holders.definitive}
          `,
          /HOLDER_STATE/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_office_holders SET revoke_reason = 'Alasan lain lagi'
            WHERE id = ${world.holders.definitive}
          `,
          /HOLDER_STATE/
        );
      });
    });

    test("a new term is written open (not already revoked) and only under an active unit", async () => {
      const sql = getAdminSql();

      await assertRejected(
        sql`
          INSERT INTO awcms_ssk_office_holders
            (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
             effective_from, revoked_at, revoke_reason, created_by)
          VALUES (${TENANT}, ${world.units.d0}, 'final_approver', ${world.users.other}, 'definitive',
                  'SK Contoh 03', '2027-01-01T00:00:00Z', now(), 'Alasan contoh yang cukup', ${world.users.dinasAdmin})
        `,
        /HOLDER_REVOKED_ON_INSERT/
      );

      await sql`UPDATE awcms_ssk_units SET status = 'inactive' WHERE id = ${world.units.d0}`;
      await assertRejected(
        insertHolder(sql, {
          unit: world.units.d0,
          user: world.users.other,
          capacity: "definitive",
          from: "2027-01-01T00:00:00Z",
          to: null,
          by: world.users.dinasAdmin,
          role: "final_approver"
        }),
        /UNIT_INACTIVE/
      );
      await sql`UPDATE awcms_ssk_units SET status = 'active' WHERE id = ${world.units.d0}`;
    });
  });

  // --- RLS write scope --------------------------------------------------------------------------

  describe("write scope as the runtime role (RLS)", () => {
    test("a connection with no actor writes nothing, to units, office holders or work areas", async () => {
      await rolledBack(TENANT, async (tx) => {
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_units
              (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
            VALUES (${TENANT}, ${world.offices.bidNew}, ${world.offices.bidNew}, 'bidang', 'dinas', 'BID-NOACTOR', ${world.users.dinasAdmin})
          `,
          /row-level security|violates row-level|PARENT_NOT_ALLOWED|UNIT_NOT_FOUND/i
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_office_holders
              (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref, effective_from, created_by)
            VALUES (${TENANT}, ${world.units.d0}, 'final_approver', ${world.users.other}, 'definitive', 'SK', now(), ${world.users.dinasAdmin})
          `,
          /row-level security|violates row-level|PARENT_NOT_ALLOWED|UNIT_NOT_FOUND/i
        );
        // An update finds no row to change: the policy hides every row from a connection with no actor.
        const updated = (await tx`
          UPDATE awcms_ssk_units SET letterhead_address = 'x' WHERE id = ${world.units.bid} RETURNING id
        `) as unknown[];

        expect(updated).toHaveLength(0);
      });
    });

    test("a dinas admin writes within the dinas institution and not in a puskesmas (cross-institution)", async () => {
      await asActor(world.users.dinasAdmin, "ssk.units.manage", async (tx) => {
        // Own institution: a bidang under the dinas.
        await tx`
          INSERT INTO awcms_ssk_units
            (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
          VALUES (${TENANT}, ${world.offices.bidNew}, ${world.offices.bidNew}, 'bidang', 'dinas', 'BID-OK', ${world.users.dinasAdmin})
        `;
        // Another institution: a pustu under a puskesmas, which is its own institution.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_units
              (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
            VALUES (${TENANT}, ${world.offices.pustuNew}, ${world.offices.pustuNew}, 'pustu', 'puskesmas', 'PST-NO', ${world.users.dinasAdmin})
          `,
          /row-level security|violates row-level/i
        );
        // Update of a unit in own institution works; a puskesmas unit updates nothing.
        const own = (await tx`
          UPDATE awcms_ssk_units SET letterhead_address = 'Alamat Contoh' WHERE id = ${world.units.bid} RETURNING id
        `) as unknown[];
        const foreign = (await tx`
          UPDATE awcms_ssk_units SET letterhead_address = 'Alamat Contoh' WHERE id = ${world.units.pkm1} RETURNING id
        `) as unknown[];

        expect(own).toHaveLength(1);
        expect(foreign).toHaveLength(0);
      });
    });

    test("a puskesmas admin writes in the puskesmas and not in the dinas (cross-unit)", async () => {
      await asActor(world.users.pkmAdmin, "ssk.units.manage", async (tx) => {
        await tx`
          INSERT INTO awcms_ssk_units
            (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
          VALUES (${TENANT}, ${world.offices.pustuNew}, ${world.offices.pustuNew}, 'pustu', 'puskesmas', 'PST-OK', ${world.users.pkmAdmin})
        `;
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_units
              (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
            VALUES (${TENANT}, ${world.offices.bidNew}, ${world.offices.bidNew}, 'bidang', 'dinas', 'BID-NO', ${world.users.pkmAdmin})
          `,
          /row-level security|violates row-level/i
        );
        const foreign = (await tx`
          UPDATE awcms_ssk_units SET letterhead_address = 'x' WHERE id = ${world.units.bid} RETURNING id
        `) as unknown[];

        expect(foreign).toHaveLength(0);
      });
    });

    test("a unit is written only as the actor: created_by must be the acting user", async () => {
      await asActor(world.users.dinasAdmin, "ssk.units.manage", async (tx) => {
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_units
              (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
            VALUES (${TENANT}, ${world.offices.bidNew}, ${world.offices.bidNew}, 'bidang', 'dinas', 'BID-FORGED', ${world.users.other})
          `,
          /row-level security|violates row-level/i
        );
      });
    });

    test("office holders: appointing and ending follow the unit scope of the permission", async () => {
      await asActor(
        world.users.pkmAdmin,
        "ssk.office_holders.assign",
        async (tx) => {
          await refusedInSavepoint(
            tx,
            (sp) => sp`
            INSERT INTO awcms_ssk_office_holders
              (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref, effective_from, created_by)
            VALUES (${TENANT}, ${world.units.d0}, 'final_approver', ${world.users.other}, 'definitive', 'SK', now(), ${world.users.pkmAdmin})
          `,
            /row-level security|violates row-level/i
          );
          await tx`
          INSERT INTO awcms_ssk_office_holders
            (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref, effective_from, created_by)
          VALUES (${TENANT}, ${world.units.pkm1}, 'final_approver', ${world.users.other}, 'definitive', 'SK', now(), ${world.users.pkmAdmin})
        `;
          const foreign = (await tx`
          UPDATE awcms_ssk_office_holders SET revoked_at = now(), revoke_reason = 'Alasan contoh yang cukup'
          WHERE id = ${world.holders.definitive} RETURNING id
        `) as unknown[];

          expect(foreign).toHaveLength(0);
        }
      );
    });

    test("another tenant's units are never written or read", async () => {
      await rolledBack(OTHER_TENANT, async (tx) => {
        await tx`SELECT set_config('ssk.actor_id', ${world.users.bUser}, true), set_config('ssk.scope_all', 'on', true)`;
        const rows = (await tx`SELECT id FROM awcms_ssk_units`) as {
          id: string;
        }[];

        expect(rows.map((row) => row.id)).toEqual([world.units.b0]);
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_units
              (tenant_id, office_id, institution_office_id, unit_kind, org_level, letter_code, created_by)
            VALUES (${TENANT}, ${world.offices.bidNew}, ${world.offices.bidNew}, 'bidang', 'dinas', 'BID-X', ${world.users.bUser})
          `,
          /row-level security|violates|foreign key|PARENT_NOT_ALLOWED/i
        );
      });
    });
  });

  // --- work areas: TST-039-2 ---------------------------------------------------------------------

  describe("work areas (REQ-039)", () => {
    const V = "99.01.01.2001";
    let datasetId = "";

    beforeAll(async () => {
      const rows = (await getAdminSql()`
        INSERT INTO awcms_idn_region_datasets
          (dataset_code, source_type, source_repository, source_path, source_commit_sha,
           source_file_sha256, row_count, status, activated_at)
        VALUES ('ssk-md-db', 'third_party_github_repository', 'example/repo', 'dataset.csv',
                'deadbeef', 'deadbeef', 1, 'active', now())
        RETURNING id
      `) as { id: string }[];

      datasetId = rows[0]!.id;
    });

    const insertArea = (
      tx: Bun.SQL,
      unitId: string,
      kind: string,
      by: string,
      code = V
    ) => tx`
      INSERT INTO awcms_ssk_unit_service_areas
        (tenant_id, unit_id, unit_kind, village_code, region_dataset_id, created_by)
      VALUES (${TENANT}, ${unitId}, ${kind}, ${code}, ${datasetId}, ${by})
    `;

    test("the table's privileges: insert and delete for the app role, no update, nothing for the worker", async () => {
      const rows = (await getAdminSql()`
        SELECT grantee, privilege_type FROM information_schema.role_table_grants
        WHERE table_name = 'awcms_ssk_unit_service_areas' AND grantee IN ('awcms_app', 'awcms_worker')
        ORDER BY grantee, privilege_type
      `) as { grantee: string; privilege_type: string }[];

      expect(rows.filter((row) => row.grantee === "awcms_worker")).toEqual([]);
      expect(
        rows
          .filter((row) => row.grantee === "awcms_app")
          .map((row) => row.privilege_type)
      ).toEqual(["DELETE", "INSERT", "SELECT"]);
    });

    test("a pustu serves only a village of its puskesmas; deleting the puskesmas village while the pustu serves it is refused", async () => {
      await asActor(world.users.pkmAdmin, "ssk.units.manage", async (tx) => {
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertArea(sp, world.units.pustu1, "pustu", world.users.pkmAdmin),
          /OUTSIDE_PARENT_AREA/
        );
        await insertArea(
          tx,
          world.units.pkm1,
          "puskesmas",
          world.users.pkmAdmin
        );
        await insertArea(tx, world.units.pustu1, "pustu", world.users.pkmAdmin);
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            DELETE FROM awcms_ssk_unit_service_areas
            WHERE unit_id = ${world.units.pkm1} AND village_code = ${V}
          `,
          /AREA_IN_USE_BY_CHILD/
        );
        await tx`DELETE FROM awcms_ssk_unit_service_areas WHERE unit_id = ${world.units.pustu1}`;
        await tx`DELETE FROM awcms_ssk_unit_service_areas WHERE unit_id = ${world.units.pkm1}`;
      });
    });

    test("TST-039-2: one village belongs to one puskesmas, in the table itself", async () => {
      await rolledBack(TENANT, async (tx) => {
        await tx`SELECT set_config('ssk.actor_id', ${world.users.dinasAdmin}, true), set_config('ssk.scope_all', 'on', true)`;
        await insertArea(
          tx,
          world.units.pkm1,
          "puskesmas",
          world.users.dinasAdmin
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertArea(
              sp,
              world.units.pkm2,
              "puskesmas",
              world.users.dinasAdmin
            ),
          /puskesmas_village_key|23505|duplicate key/
        );
      });
    });

    test("a kind with no work area takes none, rows are never updated, and the scope decides who writes", async () => {
      await rolledBack(TENANT, async (tx) => {
        await tx`SELECT set_config('ssk.actor_id', ${world.users.dinasAdmin}, true), set_config('ssk.scope_all', 'on', true)`;
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertArea(sp, world.units.bid, "bidang", world.users.dinasAdmin),
          /NO_SERVICE_AREA/
        );
        await insertArea(
          tx,
          world.units.pkm1,
          "puskesmas",
          world.users.dinasAdmin
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_unit_service_areas SET village_code = '99.01.01.2002'`,
          /permission denied|append-only|55000/i
        );
      });

      // The dinas admin has no write scope over a puskesmas's work area.
      await asActor(world.users.dinasAdmin, "ssk.units.manage", async (tx) => {
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertArea(
              sp,
              world.units.pkm1,
              "puskesmas",
              world.users.dinasAdmin
            ),
          /row-level security|violates row-level/i
        );
      });
    });
  });
});
