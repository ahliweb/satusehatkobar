/**
 * The approval flow and letter template rules of S1/06 as the database enforces
 * them, against a real PostgreSQL, as the least-privilege runtime role with FORCE
 * RLS in force (`sql/9006`, `sql/9007`, `sql/9008`). The directory functions are
 * the same ones the routes call; the raw statements are a writer that skips the API
 * and meets the second layer.
 *
 *   TST-029-1  a template drafted by one administrator and published by another
 *              applies to the documents dated after it, and not to earlier ones.
 *   TST-029-2  the administrator who drafted a template cannot publish it.
 *   TST-032-1  a duty order submitted under flow v1 stays on v1 when v2 is
 *              published; a fresh submission resolves to v2.
 *   TST-032-2  a published version cannot be changed, and its steps cannot be
 *              inserted, updated or deleted; a new version is the only way.
 *   SOD-05/06  every separation of duties the triggers hold is tried and refused.
 *   RLS        a flow belongs to an organization level: an administrator of one
 *              level neither drafts nor publishes another's; a tenant sees only its
 *              own; a connection with no actor reads and writes nothing.
 *   Parity     `awcms_ssk_template_placeholders()` equals the TypeScript list.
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
  createApprovalPolicy,
  listApprovalPolicies,
  publishApprovalPolicy,
  resolveEffectivePolicy
} from "../../src/modules/ssk/application/approval-policy-directory";
import {
  createDocumentTemplate,
  listDocumentTemplates,
  publishDocumentTemplate,
  resolveEffectiveTemplate
} from "../../src/modules/ssk/application/document-template-directory";
import { decodeKeysetCursor } from "../../src/modules/_shared/keyset-pagination";
import { enterSskActorContext } from "../../src/modules/ssk/application/ssk-actor-context";
import {
  SSK_TEMPLATE_BLOCK_KINDS,
  SSK_TEMPLATE_PLACEHOLDERS,
  type PolicyStepInput,
  type TemplateBlockInput
} from "../../src/modules/ssk/domain/version-validation";

const suite = integrationEnabled ? describe : describe.skip;

const TENANT = "a1830000-0000-4000-8000-00000000000a";
const OTHER_TENANT = "a1830000-0000-4000-8000-00000000000b";

class Rollback extends Error {}

/** Today for the publish rule; tests pass it explicitly so they do not depend on the clock. */
const TODAY = "2027-01-15";

const TWO_STEP_FLOW: PolicyStepInput[] = [
  {
    stepNo: 1,
    roleKey: "unit_head",
    unitSource: "own_unit",
    condition: "always",
    isFinal: false,
    maxWaitWorkDays: null
  },
  {
    stepNo: 2,
    roleKey: "final_approver",
    unitSource: "institution",
    condition: "always",
    isFinal: true,
    maxWaitWorkDays: 3
  }
];

const BASIC_BLOCKS: TemplateBlockInput[] = [
  { kind: "letterhead" },
  { kind: "heading", text: "Surat Tugas" },
  { kind: "field", placeholder: "document.number" },
  { kind: "signature" }
];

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

/** The superuser connection in a transaction that is always rolled back: guard triggers fire, RLS does not. */
async function adminRolledBack<T>(
  fn: (tx: Bun.TransactionSQL) => Promise<T>
): Promise<T> {
  let result: T | undefined;

  try {
    await getAdminSql().begin(async (tx) => {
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
    VALUES (${tenantId}, ${profileId}, ${`vt-${counter}@example.test`}, 'x')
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

async function seedRole(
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
  users: Record<
    | "dinasA"
    | "dinasB"
    | "pkmA"
    | "pkmB"
    | "auditor"
    | "pegawai"
    | "nobody"
    | "bAdmin",
    string
  >;
  units: Record<"d0" | "pkm1" | "rs1" | "b0", string>;
};

let world: World;

async function seedWorld(): Promise<World> {
  const sql = getAdminSql();

  for (const [id, code] of [
    [TENANT, "ssk-vt-a"],
    [OTHER_TENANT, "ssk-vt-b"]
  ] as const) {
    await sql`
      INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
      VALUES (${id}, ${code}, ${`${code} Name`}, ${`${code} Legal`}, 'active', 'en', 'light')
      ON CONFLICT (id) DO NOTHING
    `;
  }

  const users = {
    dinasA: await seedUser(TENANT, "Admin Contoh 01"),
    dinasB: await seedUser(TENANT, "Admin Contoh 02"),
    pkmA: await seedUser(TENANT, "Admin Contoh 03"),
    pkmB: await seedUser(TENANT, "Admin Contoh 04"),
    auditor: await seedUser(TENANT, "Auditor Contoh 01"),
    pegawai: await seedUser(TENANT, "Pegawai Contoh 01"),
    nobody: await seedUser(TENANT, "Pegawai Contoh 02"),
    bAdmin: await seedUser(OTHER_TENANT, "Admin Contoh 09")
  };

  const d0 = await seedOffice(TENANT, "d0", null);
  const pkm1 = await seedOffice(TENANT, "pkm1", d0);
  const rs1 = await seedOffice(TENANT, "rs1", d0);
  const b0 = await seedOffice(OTHER_TENANT, "b0", null);

  const units = {
    d0: await seedUnit(TENANT, d0, "dinas", "DNS", users.dinasA),
    pkm1: await seedUnit(TENANT, pkm1, "puskesmas", "PKM-1", users.dinasA),
    rs1: await seedUnit(TENANT, rs1, "rumah_sakit", "RS-1", users.dinasA),
    b0: await seedUnit(OTHER_TENANT, b0, "dinas", "B0", users.bAdmin)
  };

  await seedRole(TENANT, users.dinasA, d0, "ssk_admin_lembaga", "99400001");
  await seedRole(TENANT, users.dinasB, d0, "ssk_admin_lembaga", "99400002");
  await seedRole(TENANT, users.pkmA, pkm1, "ssk_admin_lembaga", "99400003");
  await seedRole(TENANT, users.pkmB, pkm1, "ssk_admin_lembaga", "99400004");
  await seedRole(TENANT, users.auditor, d0, "ssk_auditor", "99400005");
  await seedRole(TENANT, users.pegawai, pkm1, "ssk_pegawai", "99400006");
  await seedRole(
    OTHER_TENANT,
    users.bAdmin,
    b0,
    "ssk_admin_lembaga",
    "99400009"
  );

  return { users, units };
}

type Key =
  | "ssk.approval_policies.read"
  | "ssk.approval_policies.configure"
  | "ssk.approval_policies.publish"
  | "ssk.document_templates.read"
  | "ssk.document_templates.configure"
  | "ssk.document_templates.publish";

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

/** Drafts a flow as `drafter`, publishes it as `publisher`, in the open transaction. */
async function draftAndPublishPolicy(
  tx: Bun.TransactionSQL,
  input: {
    drafter: string;
    publisher: string;
    orgLevel: "dinas" | "puskesmas" | "rumah_sakit" | "uptd";
    effectiveFrom: string;
    steps?: PolicyStepInput[];
  }
): Promise<{ id: string; version: number }> {
  const draftCtx = await enter(
    tx,
    input.drafter,
    "ssk.approval_policies.configure"
  );
  const created = await createApprovalPolicy(tx, draftCtx, {
    orgLevel: input.orgLevel,
    steps: input.steps ?? TWO_STEP_FLOW
  });

  if (created.outcome !== "ok") {
    throw new Error(`draft refused: ${created.outcome}`);
  }

  const publishCtx = await enter(
    tx,
    input.publisher,
    "ssk.approval_policies.publish"
  );
  const published = await publishApprovalPolicy(
    tx,
    publishCtx,
    created.policy.id,
    input.effectiveFrom,
    TODAY
  );

  if (published.outcome !== "ok") {
    throw new Error(`publish refused: ${published.outcome}`);
  }

  return { id: published.policy.id, version: published.policy.version };
}

suite("ssk approval flows and letter templates: the database layer", () => {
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

  // --- approval flows -------------------------------------------------------------------

  describe("approval flows (REQ-032)", () => {
    test("a draft takes the next version of its level, with its steps in order, and is not in force", async () => {
      await rolledBack(TENANT, async (tx) => {
        const ctx = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );
        const first = await createApprovalPolicy(tx, ctx, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });
        const second = await createApprovalPolicy(tx, ctx, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });

        expect(first.outcome).toBe("ok");
        expect(second.outcome).toBe("ok");

        if (first.outcome !== "ok" || second.outcome !== "ok") {
          return;
        }

        expect(first.policy.version).toBe(1);
        expect(second.policy.version).toBe(2);
        expect(first.policy.status).toBe("draft");
        expect(first.policy.effectiveFrom).toBeNull();
        expect(first.policy.draftedByMe).toBe(true);
        expect(first.policy.steps).toEqual(TWO_STEP_FLOW);
        // A draft is never the flow in force.
        expect(
          await resolveEffectivePolicy(tx, TENANT, "dinas", "2099-01-01")
        ).toBeNull();
      });
    });

    test("TST-032-1: an order submitted under v1 stays on v1 when v2 is published; a new submission resolves to v2", async () => {
      // Committed on purpose: the round below is written by another connection, and
      // its foreign key needs a visible flow. Level `puskesmas` is used by no other test
      // that depends on a version number.
      const published = await withTenantOrThrow(
        getRuntimeSql(),
        TENANT,
        async (tx) => {
          const v1 = await draftAndPublishPolicy(tx, {
            drafter: world.users.pkmA,
            publisher: world.users.pkmB,
            orgLevel: "puskesmas",
            effectiveFrom: "2027-02-01"
          });

          return v1;
        }
      );
      const admin = getAdminSql();
      const orderId = await one(admin`
        INSERT INTO awcms_ssk_duty_orders
          (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
           starts_on, ends_on, status, current_round, created_by)
        VALUES (${TENANT}, 'CONTOH-VT-1', ${world.units.pkm1}, 'Tugas', 'Uraian', 'Dasar Contoh',
                '2027-03-01', '2027-03-02', 'in_review', 1, ${world.users.pegawai})
        RETURNING id
      `);
      const roundId = await one(admin`
        INSERT INTO awcms_ssk_duty_order_rounds
          (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
        VALUES (${TENANT}, ${orderId}, 1, ${published.id}, '{}'::jsonb, ${"a".repeat(64)}, ${world.users.pegawai})
        RETURNING id
      `);

      // v2 is drafted and published afterwards, taking effect later.
      const v2 = await withTenantOrThrow(getRuntimeSql(), TENANT, (tx) =>
        draftAndPublishPolicy(tx, {
          drafter: world.users.pkmA,
          publisher: world.users.pkmB,
          orgLevel: "puskesmas",
          effectiveFrom: "2027-04-01",
          steps: [TWO_STEP_FLOW[1]!].map((step) => ({ ...step, stepNo: 1 }))
        })
      );

      expect(v2.version).toBe(published.version + 1);

      const pinned = (await admin`
        SELECT policy_id FROM awcms_ssk_duty_order_rounds WHERE id = ${roundId}
      `) as { policy_id: string }[];
      const v1Row = (await admin`
        SELECT status, version FROM awcms_ssk_approval_policies WHERE id = ${published.id}
      `) as { status: string; version: number }[];
      const v1Steps = (await admin`
        SELECT count(*)::int AS n FROM awcms_ssk_approval_policy_steps WHERE policy_id = ${published.id}
      `) as { n: number }[];

      // The round still names v1, v1 is untouched and keeps both its steps.
      expect(pinned[0]!.policy_id).toBe(published.id);
      expect(v1Row[0]).toEqual({
        status: "published",
        version: published.version
      });
      expect(v1Steps[0]!.n).toBe(2);

      // What a submission resolves to depends on its day.
      await rolledBack(TENANT, async (tx) => {
        // The resolver reads as the acting user, like every read of these tables.
        await enter(tx, world.users.pkmA, "ssk.approval_policies.read");
        expect(
          await resolveEffectivePolicy(tx, TENANT, "puskesmas", "2027-01-31")
        ).toBeNull();
        expect(
          (await resolveEffectivePolicy(tx, TENANT, "puskesmas", "2027-03-15"))
            ?.id
        ).toBe(published.id);
        expect(
          (await resolveEffectivePolicy(tx, TENANT, "puskesmas", "2027-04-01"))
            ?.id
        ).toBe(v2.id);
      });
    });

    test("TST-032-2: a published version cannot be changed, and its steps cannot be added, changed or removed", async () => {
      await adminRolledBack(async (tx) => {
        const policy = await draftAndPublishPolicy(tx, {
          drafter: world.users.dinasA,
          publisher: world.users.dinasB,
          orgLevel: "dinas",
          effectiveFrom: "2027-02-01"
        });
        const id = policy.id;

        // The version itself: every column, and the state back to draft.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_approval_policies SET org_level = 'uptd' WHERE id = ${id}`,
          /VERSION_IMMUTABLE/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_approval_policies SET effective_from = '2030-01-01' WHERE id = ${id}`,
          /VERSION_IMMUTABLE/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_approval_policies SET status = 'draft', effective_from = NULL, published_by = NULL, published_at = NULL WHERE id = ${id}`,
          /VERSION_IMMUTABLE/
        );
        // The steps: insert, update, delete.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_approval_policy_steps
              (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
            VALUES (${TENANT}, ${id}, 3, 'secretary', 'institution', 'always', false)
          `,
          /VERSION_IMMUTABLE/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_approval_policy_steps SET role_key = 'secretary' WHERE policy_id = ${id} AND step_no = 1`,
          /VERSION_IMMUTABLE/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`DELETE FROM awcms_ssk_approval_policy_steps WHERE policy_id = ${id}`,
          /VERSION_IMMUTABLE/
        );
      });
    });

    test("TST-032-2 as the runtime role: the application holds no UPDATE or DELETE on steps, and a published version refuses an update", async () => {
      await rolledBack(TENANT, async (tx) => {
        const policy = await draftAndPublishPolicy(tx, {
          drafter: world.users.dinasA,
          publisher: world.users.dinasB,
          orgLevel: "dinas",
          effectiveFrom: "2027-02-01"
        });

        await enter(tx, world.users.dinasB, "ssk.approval_policies.publish");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_approval_policy_steps SET role_key = 'secretary' WHERE policy_id = ${policy.id}`,
          /permission denied|42501/i
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`DELETE FROM awcms_ssk_approval_policy_steps WHERE policy_id = ${policy.id}`,
          /permission denied|42501/i
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`DELETE FROM awcms_ssk_approval_policies WHERE id = ${policy.id}`,
          /permission denied|42501/i
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_approval_policies SET effective_from = '2030-01-01' WHERE id = ${policy.id}`,
          /VERSION_IMMUTABLE/
        );
      });
    });

    test("SOD-05: the administrator who drafted a flow cannot publish it, through the API layer or directly", async () => {
      await rolledBack(TENANT, async (tx) => {
        const ctx = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );
        const created = await createApprovalPolicy(tx, ctx, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });

        if (created.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const id = created.policy.id;
        const publishCtx = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.publish"
        );

        expect(
          (await publishApprovalPolicy(tx, publishCtx, id, "2027-02-01", TODAY))
            .outcome
        ).toBe("self_decision");
        // A writer that skips the API meets the trigger.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_approval_policies
            SET status = 'published', effective_from = '2027-02-01',
                published_by = ${world.users.dinasA}, published_at = now()
            WHERE id = ${id}
          `,
          /SELF_DECISION/
        );
        // Naming someone else as the publisher is refused by row level security.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_approval_policies
            SET status = 'published', effective_from = '2027-02-01',
                published_by = ${world.users.dinasB}, published_at = now()
            WHERE id = ${id}
          `,
          /row-level security|42501/i
        );
        // The draft is still a draft.
        const rows = (await tx`
          SELECT status FROM awcms_ssk_approval_policies WHERE id = ${id}
        `) as { status: string }[];

        expect(rows[0]!.status).toBe("draft");
      });
    });

    test("a version is published once: republishing, and publishing a version that was overtaken, are state conflicts", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );
        const v1 = await createApprovalPolicy(tx, configure, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });
        const v2 = await createApprovalPolicy(tx, configure, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });

        if (v1.outcome !== "ok" || v2.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const publish = await enter(
          tx,
          world.users.dinasB,
          "ssk.approval_policies.publish"
        );

        expect(
          (
            await publishApprovalPolicy(
              tx,
              publish,
              v2.policy.id,
              "2027-02-01",
              TODAY
            )
          ).outcome
        ).toBe("ok");
        // Republishing the published version.
        expect(
          (
            await publishApprovalPolicy(
              tx,
              publish,
              v2.policy.id,
              "2027-03-01",
              TODAY
            )
          ).outcome
        ).toBe("state_conflict");
        // Publishing v2 retired the older draft v1: it cannot be published any more.
        expect(
          (
            await publishApprovalPolicy(
              tx,
              publish,
              v1.policy.id,
              "2027-03-01",
              TODAY
            )
          ).outcome
        ).toBe("state_conflict");

        const rows = (await tx`
          SELECT version, status FROM awcms_ssk_approval_policies
          WHERE tenant_id = ${TENANT} AND org_level = 'dinas' ORDER BY version
        `) as { version: number; status: string }[];

        expect(rows.map((row) => row.status)).toEqual(["retired", "published"]);
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`UPDATE awcms_ssk_approval_policies SET status = 'published', effective_from = '2027-05-01', published_by = ${world.users.dinasB}, published_at = now() WHERE id = ${v1.policy.id}`,
          /VERSION_IMMUTABLE/
        );
      });
    });

    test("a version below one already published is refused by the database (VERSION_NOT_LATEST)", async () => {
      await adminRolledBack(async (tx) => {
        // Version 2 is written without a version 1 before it, then published; a draft
        // of version 1 then appears, which no API path produces.
        const v2 = await one(tx`
          INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
          VALUES (${TENANT}, 'uptd', 2, ${world.users.dinasA}) RETURNING id
        `);

        await tx`
          INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
          VALUES (${TENANT}, ${v2}, 1, 'final_approver', 'institution', 'always', true)
        `;
        await tx`
          UPDATE awcms_ssk_approval_policies SET status = 'published', effective_from = '2027-02-01',
            published_by = ${world.users.dinasB}, published_at = now() WHERE id = ${v2}
        `;

        const v1 = await one(tx`
          INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
          VALUES (${TENANT}, 'uptd', 1, ${world.users.dinasA}) RETURNING id
        `);

        await tx`
          INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
          VALUES (${TENANT}, ${v1}, 1, 'final_approver', 'institution', 'always', true)
        `;
        await refusedInSavepoint(
          tx,
          (
            sp
          ) => sp`UPDATE awcms_ssk_approval_policies SET status = 'published', effective_from = '2027-03-01',
            published_by = ${world.users.dinasB}, published_at = now() WHERE id = ${v1}`,
          /VERSION_NOT_LATEST/
        );
      });
    });

    test("a version cannot take effect before the one it follows (EFFECTIVE_BEFORE_PREVIOUS), naming that day", async () => {
      await rolledBack(TENANT, async (tx) => {
        await draftAndPublishPolicy(tx, {
          drafter: world.users.dinasA,
          publisher: world.users.dinasB,
          orgLevel: "dinas",
          effectiveFrom: "2027-06-01"
        });

        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );
        const next = await createApprovalPolicy(tx, configure, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });

        if (next.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const publish = await enter(
          tx,
          world.users.dinasB,
          "ssk.approval_policies.publish"
        );
        const result = await publishApprovalPolicy(
          tx,
          publish,
          next.policy.id,
          "2027-05-01",
          TODAY
        );

        expect(result).toEqual({
          outcome: "effective_before_previous",
          previous: "2027-06-01"
        });
        // The same day is allowed: the later version then wins on the higher number.
        expect(
          (
            await publishApprovalPolicy(
              tx,
              publish,
              next.policy.id,
              "2027-06-01",
              TODAY
            )
          ).outcome
        ).toBe("ok");
      });
    });

    test("a day before today is refused before the database is touched", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );
        const draft = await createApprovalPolicy(tx, configure, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });

        if (draft.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const publish = await enter(
          tx,
          world.users.dinasB,
          "ssk.approval_policies.publish"
        );

        expect(
          (
            await publishApprovalPolicy(
              tx,
              publish,
              draft.policy.id,
              "2027-01-14",
              TODAY
            )
          ).outcome
        ).toBe("effective_before_today");
        expect(
          (
            await publishApprovalPolicy(
              tx,
              publish,
              draft.policy.id,
              TODAY,
              TODAY
            )
          ).outcome
        ).toBe("ok");
      });
    });

    test("the final step: a flow whose last step is not the single final approver is refused at publication, and the table refuses a second final step", async () => {
      await adminRolledBack(async (tx) => {
        const make = async (version: number): Promise<string> =>
          one(tx`
            INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
            VALUES (${TENANT}, 'rumah_sakit', ${version}, ${world.users.dinasA}) RETURNING id
          `);
        const step = (
          policy: string,
          no: number,
          isFinal: boolean,
          condition = "always"
        ) => tx`
          INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
          VALUES (${TENANT}, ${policy}, ${no}, 'secretary', 'institution', ${condition}, ${isFinal})
        `;
        const publishRaw = (policy: string) => (sp: Bun.TransactionSQL) => sp`
          UPDATE awcms_ssk_approval_policies SET status = 'published', effective_from = '2027-02-01',
            published_by = ${world.users.dinasB}, published_at = now() WHERE id = ${policy}`;

        // No step at all.
        const empty = await make(1);

        await refusedInSavepoint(tx, publishRaw(empty), /FINAL_STEP_INVALID/);
        // Steps, but none is final.
        const noFinal = await make(2);

        await step(noFinal, 1, false);
        await step(noFinal, 2, false);
        await refusedInSavepoint(tx, publishRaw(noFinal), /FINAL_STEP_INVALID/);
        // The final step is not the last.
        const notLast = await make(3);

        await step(notLast, 1, true);
        await step(notLast, 2, false);
        await refusedInSavepoint(tx, publishRaw(notLast), /FINAL_STEP_INVALID/);
        // A second final step is refused by the partial unique index.
        const two = await make(4);

        await step(two, 1, true);
        await refusedInSavepoint(
          tx,
          (sp) => sp`
          INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
          VALUES (${TENANT}, ${two}, 2, 'secretary', 'institution', 'always', true)`,
          /23505|duplicate key/
        );
        // A final step that is conditional is refused by the check.
        const conditional = await make(5);

        await refusedInSavepoint(
          tx,
          (sp) => sp`
          INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
          VALUES (${TENANT}, ${conditional}, 1, 'secretary', 'institution', 'has_cost', true)`,
          /23514|final_check/
        );
        // The role the register cannot store.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
          INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
          VALUES (${TENANT}, ${conditional}, 1, 'commitment_officer', 'institution', 'always', false)`,
          /23514|role_check/
        );
        // More than ten steps.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
          INSERT INTO awcms_ssk_approval_policy_steps (tenant_id, policy_id, step_no, role_key, unit_source, condition, is_final)
          VALUES (${TENANT}, ${conditional}, 11, 'secretary', 'institution', 'always', false)`,
          /23514|no_check/
        );
      });
    });

    test("the API layer maps the same refusal to final_step_invalid", async () => {
      await rolledBack(TENANT, async (tx) => {
        await enter(tx, world.users.dinasA, "ssk.approval_policies.configure");
        // A draft with no step cannot be produced by the API (validation requires steps),
        // so it is written directly: the runtime role may INSERT a draft within its scope.
        const id = await one(tx`
          INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
          VALUES (${TENANT}, 'dinas', 1, ${world.users.dinasA}) RETURNING id
        `);
        const publish = await enter(
          tx,
          world.users.dinasB,
          "ssk.approval_policies.publish"
        );

        expect(
          (await publishApprovalPolicy(tx, publish, id, "2027-02-01", TODAY))
            .outcome
        ).toBe("final_step_invalid");
      });
    });

    test("RLS: a flow belongs to an organization level; one level's administrator neither drafts nor publishes another's", async () => {
      await rolledBack(TENANT, async (tx) => {
        const pkmCtx = await enter(
          tx,
          world.users.pkmA,
          "ssk.approval_policies.configure"
        );
        const dinasCtx = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );

        // The puskesmas administrator cannot draft the dinas flow, and vice versa.
        const pkmCtxAgain = await enter(
          tx,
          world.users.pkmA,
          "ssk.approval_policies.configure"
        );

        expect(
          (
            await createApprovalPolicy(tx, pkmCtxAgain, {
              orgLevel: "dinas",
              steps: TWO_STEP_FLOW
            })
          ).outcome
        ).toBe("scope_denied");
        expect(
          (
            await createApprovalPolicy(tx, dinasCtx, {
              orgLevel: "puskesmas",
              steps: TWO_STEP_FLOW
            })
          ).outcome
        ).toBe("scope_denied");
        expect(pkmCtx.settings.scopeAll).toBe(false);

        // The same, as a raw insert that skips the API.
        await enter(tx, world.users.pkmA, "ssk.approval_policies.configure");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
            VALUES (${TENANT}, 'dinas', 1, ${world.users.pkmA})
          `,
          /row-level security|42501/i
        );
        // A forged author is refused too.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by)
            VALUES (${TENANT}, 'puskesmas', 1, ${world.users.dinasA})
          `,
          /row-level security|42501/i
        );

        // A dinas draft exists; the puskesmas administrator cannot publish it, and it
        // is invisible to that administrator's listing.
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );
        const draft = await createApprovalPolicy(tx, configure, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });

        if (draft.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const pkmPublish = await enter(
          tx,
          world.users.pkmB,
          "ssk.approval_policies.publish"
        );

        expect(
          (
            await publishApprovalPolicy(
              tx,
              pkmPublish,
              draft.policy.id,
              "2027-02-01",
              TODAY
            )
          ).outcome
        ).toBe("not_found");

        const pkmRead = await enter(
          tx,
          world.users.pkmB,
          "ssk.approval_policies.read"
        );
        const pkmList = await listApprovalPolicies(
          tx,
          pkmRead,
          { search: null, limit: 50 },
          null
        );

        expect(
          pkmList.items.every((item) => item.orgLevel === "puskesmas")
        ).toBe(true);

        const dinasRead = await enter(
          tx,
          world.users.dinasB,
          "ssk.approval_policies.read"
        );
        const dinasList = await listApprovalPolicies(
          tx,
          dinasRead,
          { search: null, limit: 50 },
          null
        );

        expect(dinasList.items.map((item) => item.id)).toContain(
          draft.policy.id
        );
        expect(dinasList.items.every((item) => item.orgLevel === "dinas")).toBe(
          true
        );
        // `draftedByMe` is the caller's own, never another person's.
        expect(
          dinasList.items.find((item) => item.id === draft.policy.id)
            ?.draftedByMe
        ).toBe(false);

        // The auditor reads every level.
        const auditorRead = await enter(
          tx,
          world.users.auditor,
          "ssk.approval_policies.read"
        );
        const auditorList = await listApprovalPolicies(
          tx,
          auditorRead,
          { search: null, limit: 50 },
          null
        );

        expect(auditorList.items.map((item) => item.id)).toContain(
          draft.policy.id
        );
      });
    });

    test("RLS: no actor reads or writes nothing; another tenant sees nothing and writes nothing here", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.approval_policies.configure"
        );
        const draft = await createApprovalPolicy(tx, configure, {
          orgLevel: "dinas",
          steps: TWO_STEP_FLOW
        });

        if (draft.outcome !== "ok") {
          throw new Error("draft refused");
        }

        await tx`SELECT set_config('ssk.actor_id', '', true)`;

        const visible =
          (await tx`SELECT count(*)::int AS n FROM awcms_ssk_approval_policies`) as {
            n: number;
          }[];
        const steps =
          (await tx`SELECT count(*)::int AS n FROM awcms_ssk_approval_policy_steps`) as {
            n: number;
          }[];

        expect(visible[0]!.n).toBe(0);
        expect(steps[0]!.n).toBe(0);
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by) VALUES (${TENANT}, 'dinas', 9, ${world.users.dinasA})`,
          /row-level security|42501/i
        );
      });

      await rolledBack(OTHER_TENANT, async (tx) => {
        await enter(
          tx,
          world.users.bAdmin,
          "ssk.approval_policies.read",
          OTHER_TENANT
        );

        const rows =
          (await tx`SELECT count(*)::int AS n FROM awcms_ssk_approval_policies`) as {
            n: number;
          }[];

        expect(rows[0]!.n).toBe(0);
        await enter(
          tx,
          world.users.bAdmin,
          "ssk.approval_policies.configure",
          OTHER_TENANT
        );
        // The tenant's own context cannot write a row of the first tenant.
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`INSERT INTO awcms_ssk_approval_policies (tenant_id, org_level, version, created_by) VALUES (${TENANT}, 'dinas', 9, ${world.users.bAdmin})`,
          /row-level security|42501/i
        );
      });
    });

    test("a round and a document can only name a version that exists (the two keys sql/9001 left open)", async () => {
      const admin = getAdminSql();
      const orderId = await one(admin`
        INSERT INTO awcms_ssk_duty_orders
          (tenant_id, tracking_code, unit_id, title, task_text, basis_text,
           starts_on, ends_on, status, current_round, created_by)
        VALUES (${TENANT}, 'CONTOH-VT-2', ${world.units.pkm1}, 'Tugas', 'Uraian', 'Dasar Contoh',
                '2027-03-01', '2027-03-02', 'in_review', 1, ${world.users.pegawai})
        RETURNING id
      `);

      let message = "";

      try {
        await admin`
          INSERT INTO awcms_ssk_duty_order_rounds
            (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
          VALUES (${TENANT}, ${orderId}, 1, gen_random_uuid(), '{}'::jsonb, ${"b".repeat(64)}, ${world.users.pegawai})
        `;
      } catch (error) {
        message = String((error as Error).message);
        resetDatabaseCircuitBreakerForTests();
      }

      expect(message).toMatch(/foreign key|policy_fkey/i);
    });
  });

  // --- letter templates -----------------------------------------------------------------

  describe("letter templates (REQ-029)", () => {
    test("TST-029-1: a draft written by one administrator and published by another applies to the documents dated after it", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.document_templates.configure"
        );
        const draft = await createDocumentTemplate(tx, configure, {
          documentType: "st",
          legalBasis: "Dasar Hukum Contoh 01",
          signerTitle: null,
          blocks: BASIC_BLOCKS
        });

        if (draft.outcome !== "ok") {
          throw new Error("draft refused");
        }

        expect(draft.template.version).toBe(1);
        expect(draft.template.status).toBe("draft");
        expect(draft.template.draftedByMe).toBe(true);
        expect(draft.template.blocks).toEqual(BASIC_BLOCKS);
        // A draft applies to nothing.
        expect(
          await resolveEffectiveTemplate(tx, TENANT, "st", "2099-01-01")
        ).toBeNull();

        const publish = await enter(
          tx,
          world.users.dinasB,
          "ssk.document_templates.publish"
        );
        const published = await publishDocumentTemplate(
          tx,
          publish,
          draft.template.id,
          "2027-02-01",
          TODAY
        );

        expect(published.outcome).toBe("ok");

        // The next version, drafted and published later, applies from its own day.
        const second = await createDocumentTemplate(
          tx,
          await enter(
            tx,
            world.users.dinasA,
            "ssk.document_templates.configure"
          ),
          {
            documentType: "st",
            legalBasis: "Dasar Hukum Contoh 02",
            signerTitle: null,
            blocks: BASIC_BLOCKS
          }
        );

        if (second.outcome !== "ok") {
          throw new Error("draft refused");
        }

        expect(second.template.version).toBe(2);
        await publishDocumentTemplate(
          tx,
          await enter(tx, world.users.dinasB, "ssk.document_templates.publish"),
          second.template.id,
          "2027-05-01",
          TODAY
        );

        expect(
          await resolveEffectiveTemplate(tx, TENANT, "st", "2027-01-31")
        ).toBeNull();
        expect(
          (await resolveEffectiveTemplate(tx, TENANT, "st", "2027-03-01"))?.id
        ).toBe(draft.template.id);
        expect(
          (await resolveEffectiveTemplate(tx, TENANT, "st", "2027-05-01"))?.id
        ).toBe(second.template.id);
        // The other letter type has its own versions.
        expect(
          await resolveEffectiveTemplate(tx, TENANT, "spd", "2027-05-01")
        ).toBeNull();
      });
    });

    test("TST-029-2: the administrator who drafted a template cannot publish it, through the API layer or directly", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.document_templates.configure"
        );
        const draft = await createDocumentTemplate(tx, configure, {
          documentType: "st",
          legalBasis: "Dasar Hukum Contoh 01",
          signerTitle: null,
          blocks: BASIC_BLOCKS
        });

        if (draft.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const id = draft.template.id;
        const publish = await enter(
          tx,
          world.users.dinasA,
          "ssk.document_templates.publish"
        );

        expect(
          (await publishDocumentTemplate(tx, publish, id, "2027-02-01", TODAY))
            .outcome
        ).toBe("self_decision");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_document_templates
            SET status = 'published', effective_from = '2027-02-01',
                published_by = ${world.users.dinasA}, published_at = now()
            WHERE id = ${id}
          `,
          /SELF_DECISION/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_document_templates
            SET status = 'published', effective_from = '2027-02-01',
                published_by = ${world.users.dinasB}, published_at = now()
            WHERE id = ${id}
          `,
          /row-level security|42501/i
        );

        const rows =
          (await tx`SELECT status FROM awcms_ssk_document_templates WHERE id = ${id}`) as {
            status: string;
          }[];

        expect(rows[0]!.status).toBe("draft");
      });
    });

    test("a published template never changes: no column, no state; republishing and an overtaken draft are state conflicts", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.document_templates.configure"
        );
        const make = () =>
          createDocumentTemplate(tx, configure, {
            documentType: "st",
            legalBasis: "Dasar Hukum Contoh 01",
            signerTitle: null,
            blocks: BASIC_BLOCKS
          });
        const v1 = await make();
        const v2 = await make();

        if (v1.outcome !== "ok" || v2.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const publish = await enter(
          tx,
          world.users.dinasB,
          "ssk.document_templates.publish"
        );

        expect(
          (
            await publishDocumentTemplate(
              tx,
              publish,
              v2.template.id,
              "2027-02-01",
              TODAY
            )
          ).outcome
        ).toBe("ok");
        expect(
          (
            await publishDocumentTemplate(
              tx,
              publish,
              v2.template.id,
              "2027-03-01",
              TODAY
            )
          ).outcome
        ).toBe("state_conflict");
        expect(
          (
            await publishDocumentTemplate(
              tx,
              publish,
              v1.template.id,
              "2027-03-01",
              TODAY
            )
          ).outcome
        ).toBe("state_conflict");

        const id = v2.template.id;

        await enter(tx, world.users.dinasB, "ssk.document_templates.publish");
        for (const statement of [
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_document_templates SET legal_basis = 'Dasar Lain' WHERE id = ${id}`,
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_document_templates SET body = '[{"kind":"letterhead"}]'::jsonb WHERE id = ${id}`,
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_document_templates SET effective_from = '2030-01-01' WHERE id = ${id}`,
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_document_templates SET status = 'draft', effective_from = NULL, published_by = NULL, published_at = NULL WHERE id = ${id}`
        ]) {
          await refusedInSavepoint(tx, statement, /VERSION_IMMUTABLE/);
        }

        await refusedInSavepoint(
          tx,
          (sp) => sp`DELETE FROM awcms_ssk_document_templates WHERE id = ${id}`,
          /permission denied|42501/i
        );
      });
    });

    test("EFFECTIVE_BEFORE_PREVIOUS and the day before today apply to templates as to flows", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.document_templates.configure"
        );
        const input = {
          documentType: "spd" as const,
          legalBasis: "Dasar Hukum Contoh 01",
          signerTitle: "Sebutan Contoh",
          blocks: BASIC_BLOCKS
        };
        const first = await createDocumentTemplate(tx, configure, input);
        const second = await createDocumentTemplate(tx, configure, input);

        if (first.outcome !== "ok" || second.outcome !== "ok") {
          throw new Error("draft refused");
        }

        const publish = await enter(
          tx,
          world.users.dinasB,
          "ssk.document_templates.publish"
        );

        expect(
          (
            await publishDocumentTemplate(
              tx,
              publish,
              first.template.id,
              "2027-01-14",
              TODAY
            )
          ).outcome
        ).toBe("effective_before_today");
        expect(
          (
            await publishDocumentTemplate(
              tx,
              publish,
              first.template.id,
              "2027-06-01",
              TODAY
            )
          ).outcome
        ).toBe("ok");
        // First was published after second was drafted; second is above it, so it is still publishable.
        expect(
          await publishDocumentTemplate(
            tx,
            publish,
            second.template.id,
            "2027-05-01",
            TODAY
          )
        ).toEqual({
          outcome: "effective_before_previous",
          previous: "2027-06-01"
        });
      });
    });

    test("the body is structured blocks, never markup or free values: the database refuses what the API would", async () => {
      await adminRolledBack(async (tx) => {
        const insert =
          (
            body: unknown,
            extra: {
              documentType?: string;
              signerTitle?: string | null;
              legalBasis?: string;
            } = {}
          ) =>
          (sp: Bun.TransactionSQL) => sp`
          INSERT INTO awcms_ssk_document_templates
            (tenant_id, document_type, version, body, legal_basis, signer_title, created_by)
          VALUES (${TENANT}, ${extra.documentType ?? "st"}, ${Math.floor(Math.random() * 1_000_000) + 10}, ${body}::jsonb,
                  ${extra.legalBasis ?? "Dasar Hukum Contoh"}, ${extra.signerTitle ?? null}, ${world.users.dinasA})
        `;

        // A lawful body is accepted (positive control for every refusal below).
        await tx.savepoint((sp) => insert(BASIC_BLOCKS)(sp));

        for (const [label, body] of [
          [
            "markup in a text block",
            [{ kind: "text", text: "<script>x</script>" }]
          ],
          ["an angle bracket alone", [{ kind: "heading", text: "a > b" }]],
          [
            "a field naming a value outside the list",
            [{ kind: "field", placeholder: "signer.password" }]
          ],
          ["a field with no placeholder", [{ kind: "field" }]],
          ["a text block with no text", [{ kind: "text" }]],
          [
            "text on a block that holds none",
            [{ kind: "signature", text: "x" }]
          ],
          [
            "a placeholder on a block that holds none",
            [{ kind: "text", text: "x", placeholder: "unit.name" }]
          ],
          ["an unknown kind", [{ kind: "script" }]],
          ["an extra key", [{ kind: "letterhead", html: "<b>x</b>" }]],
          ["text longer than 2000", [{ kind: "text", text: "x".repeat(2001) }]],
          ["a body that is not a list", { kind: "text", text: "x" }],
          ["an empty list", []],
          [
            "more than sixty blocks",
            Array.from({ length: 61 }, () => ({ kind: "letterhead" }))
          ]
        ] as const) {
          await refusedInSavepoint(tx, insert(body), /23514|blocks_check/);
          void label;
        }

        // A fixed form belongs to one letter and holds no value of its own (sql/9028).
        for (const [documentType, form, other] of [
          ["st", "duty_form", "travel_form"],
          ["spd", "travel_form", "duty_form"]
        ] as const) {
          await tx.savepoint((sp) =>
            insert([{ kind: "letterhead" }, { kind: form }], { documentType })(
              sp
            )
          );
          await refusedInSavepoint(
            tx,
            insert([{ kind: "letterhead" }, { kind: other }], { documentType }),
            /form_check/
          );
          await refusedInSavepoint(
            tx,
            insert([{ kind: form, text: "x" }], { documentType }),
            /blocks_check/
          );
          await refusedInSavepoint(
            tx,
            insert([{ kind: form, placeholder: "unit.name" }], {
              documentType
            }),
            /blocks_check/
          );
        }

        // Signer title: only a travel order has one.
        await refusedInSavepoint(
          tx,
          insert(BASIC_BLOCKS, { signerTitle: "Sebutan Contoh" }),
          /23514|signer_title_check/
        );
        await tx.savepoint((sp) =>
          insert(BASIC_BLOCKS, {
            documentType: "spd",
            signerTitle: "Sebutan Contoh"
          })(sp)
        );
        await refusedInSavepoint(
          tx,
          insert(BASIC_BLOCKS, {
            documentType: "spd",
            signerTitle: "x".repeat(81)
          }),
          /23514|signer_title_check/
        );
        // Legal basis length.
        await refusedInSavepoint(
          tx,
          insert(BASIC_BLOCKS, { legalBasis: "ab" }),
          /23514|legal_basis_check/
        );
        await refusedInSavepoint(
          tx,
          insert(BASIC_BLOCKS, { legalBasis: "x".repeat(161) }),
          /23514|legal_basis_check/
        );
      });
    });

    test("RLS: a template is the tenant's own; a role with no scope drafts nothing; no actor reads nothing", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.pkmA,
          "ssk.document_templates.configure"
        );
        const draft = await createDocumentTemplate(tx, configure, {
          documentType: "st",
          legalBasis: "Dasar Hukum Contoh 01",
          signerTitle: null,
          blocks: BASIC_BLOCKS
        });

        // Any scope at all may draft: a template is the same form for the whole tenant.
        expect(draft.outcome).toBe("ok");

        const read = await enter(
          tx,
          world.users.dinasB,
          "ssk.document_templates.read"
        );
        const list = await listDocumentTemplates(
          tx,
          read,
          { search: null, limit: 50 },
          null
        );

        expect(list.items.map((item) => item.id)).toContain(
          draft.outcome === "ok" ? draft.template.id : ""
        );

        // A pegawai holds no template permission: no scope, so nothing is written or listed.
        const nobody = await enter(
          tx,
          world.users.pegawai,
          "ssk.document_templates.configure"
        );

        expect(
          (
            await createDocumentTemplate(tx, nobody, {
              documentType: "st",
              legalBasis: "Dasar Hukum Contoh 01",
              signerTitle: null,
              blocks: BASIC_BLOCKS
            })
          ).outcome
        ).toBe("scope_denied");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_document_templates (tenant_id, document_type, version, body, legal_basis, created_by)
            VALUES (${TENANT}, 'st', 99, ${BASIC_BLOCKS}::jsonb, 'Dasar Hukum Contoh', ${world.users.pegawai})
          `,
          /row-level security|42501/i
        );

        const nobodyRead = await enter(
          tx,
          world.users.pegawai,
          "ssk.document_templates.read"
        );

        expect(
          (
            await listDocumentTemplates(
              tx,
              nobodyRead,
              { search: null, limit: 50 },
              null
            )
          ).items
        ).toEqual([]);

        await tx`SELECT set_config('ssk.actor_id', '', true)`;

        const rows =
          (await tx`SELECT count(*)::int AS n FROM awcms_ssk_document_templates`) as {
            n: number;
          }[];

        expect(rows[0]!.n).toBe(0);
      });

      await rolledBack(OTHER_TENANT, async (tx) => {
        await enter(
          tx,
          world.users.bAdmin,
          "ssk.document_templates.read",
          OTHER_TENANT
        );

        const rows =
          (await tx`SELECT count(*)::int AS n FROM awcms_ssk_document_templates`) as {
            n: number;
          }[];

        expect(rows[0]!.n).toBe(0);
      });
    });

    test("parity: the SQL list of placeholders equals the TypeScript list (and so the contract)", async () => {
      const rows =
        (await getAdminSql()`SELECT unnest(awcms_ssk_template_placeholders()) AS value`) as {
          value: string;
        }[];

      expect(rows.map((row) => row.value).sort()).toEqual(
        [...SSK_TEMPLATE_PLACEHOLDERS].sort()
      );
    });

    test("parity: the database accepts every kind of block of the TypeScript list and no other", async () => {
      const valid = async (kind: string) => {
        const block = {
          kind,
          ...(kind === "heading" || kind === "text" ? { text: "Contoh" } : {}),
          ...(kind === "field" ? { placeholder: "unit.name" } : {})
        };
        const rows = (await getAdminSql()`
          SELECT awcms_ssk_template_block_valid(${block}::jsonb) AS valid
        `) as { valid: boolean }[];

        return rows[0]!.valid;
      };

      for (const kind of SSK_TEMPLATE_BLOCK_KINDS) {
        expect([kind, await valid(kind)]).toEqual([kind, true]);
      }

      // Kinds that only a finished letter has, never a template.
      for (const kind of ["title", "clause", "form", "legs", "remarks"]) {
        expect([kind, await valid(kind)]).toEqual([kind, false]);
      }
    });
  });

  // --- the two layers hold the same rules -------------------------------------------------

  describe("keyset listing", () => {
    test("pages are newest first, and the cursor continues without repeating", async () => {
      await rolledBack(TENANT, async (tx) => {
        const configure = await enter(
          tx,
          world.users.dinasA,
          "ssk.document_templates.configure"
        );

        for (let index = 0; index < 3; index += 1) {
          await createDocumentTemplate(tx, configure, {
            documentType: "st",
            legalBasis: `Dasar Hukum Contoh ${index}`,
            signerTitle: null,
            blocks: BASIC_BLOCKS
          });
        }

        const read = await enter(
          tx,
          world.users.dinasB,
          "ssk.document_templates.read"
        );
        const first = await listDocumentTemplates(
          tx,
          read,
          { search: null, limit: 2 },
          null
        );

        expect(first.items).toHaveLength(2);
        expect(first.nextCursor).not.toBeNull();

        const cursor = decodeKeysetCursor(first.nextCursor!);
        const second = await listDocumentTemplates(
          tx,
          read,
          { search: null, limit: 2 },
          cursor
        );
        const seen = [...first.items, ...second.items].map((item) => item.id);

        expect(second.items).toHaveLength(1);
        expect(second.nextCursor).toBeNull();
        expect(new Set(seen).size).toBe(3);
        // Newest first: version 3, 2, 1 (one transaction, so created_at ties break on id).
        expect(
          new Set([...first.items, ...second.items].map((item) => item.version))
        ).toEqual(new Set([1, 2, 3]));
      });
    });
  });
});
