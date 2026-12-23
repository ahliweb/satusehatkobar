/**
 * The shared list of funding sources and account codes (issue #260, REQ-079, THR-006),
 * database layer: `application/budget-code-directory.ts` and the policies and guards of
 * `sql/9032`, against a real PostgreSQL, as the least-privilege runtime role with FORCE
 * RLS in force. The raw statements are a writer that skips the API and meets the second
 * layer.
 *
 *   TST-079-1  an entry the administrator of the dinas adds can be picked in every
 *              institution.
 *   TST-079-2  the administrator of another institution is refused by the application
 *              and, without it, by the database.
 *   TST-079-3  a cost line takes only a code of the list: of its kind, active, of this
 *              tenant, written as it is on the list.
 *   TST-079-4  a deactivated entry can no longer be picked; an order in review and the
 *              lines already written keep it.
 *   TST-079-5  a draft that names a deactivated entry cannot be submitted.
 *   TST-079-7  an active code is not listed again in another letter case.
 *   TST-079-8  a code added in the wrong letter case can be replaced.
 *
 * The routes are in `ssk-master-data-api.integration.test.ts` (the list) and in
 * `ssk-duty-order-api.integration.test.ts` (the cost lines).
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
  decideAs,
  enter,
  readyOrder,
  refusedInSavepoint,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  seedPerson,
  submit,
  TENANT,
  writeCosts,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { seedBudgetCodes } from "./ssk-budget-code-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  createBudgetCode,
  listBudgetCodes,
  updateBudgetCode,
  type BudgetCodeView
} from "../../src/modules/ssk/application/budget-code-directory";
import { readCosts } from "../../src/modules/ssk/application/duty-order-draft";
import { scopeHoldsDinas } from "../../src/modules/ssk/application/ssk-actor-context";
import {
  BUDGET_CODES_PER_KIND_MAX,
  type BudgetCodeKind,
  type BudgetCodeUpdateInput,
  type BudgetCodeWriteInput
} from "../../src/modules/ssk/domain/budget-code-validation";
import { DUTY_MESSAGES } from "../../src/modules/ssk/domain/duty-order-validation";

const suite = integrationEnabled ? describe : describe.skip;

const OTHER_TENANT = "a1930000-0000-4000-8000-00000000000b";

let world: ApprovalWorld;
/** The administrators of the institutions: two of the dinas, one of each other. */
const admins = { dinas: "", bidang: "", pkm: "", rs: "" };

/** The three institutions of the world, each with an employee who writes orders. */
const institutions = () =>
  [
    [
      world.users.creatorBidang,
      world.units.bidang,
      world.employments.execBidang
    ],
    [world.users.creatorPkm, world.units.pkm, world.employments.execPkm],
    [world.users.creatorRs, world.units.rs, world.employments.execRs]
  ] as const;

async function add(
  tx: Bun.TransactionSQL,
  by: string,
  over: Partial<BudgetCodeWriteInput> = {}
) {
  const ctx = await enter(tx, by, "ssk.budget_codes.manage");

  return createBudgetCode(tx, ctx, {
    kind: "funding_source",
    code: "CONTOH-A",
    name: "Sumber dana contoh A",
    ...over
  });
}

/** An entry the administrator of the dinas has added. */
async function added(
  tx: Bun.TransactionSQL,
  over: Partial<BudgetCodeWriteInput> = {}
): Promise<BudgetCodeView> {
  const result = await add(tx, admins.dinas, over);

  if (result.outcome !== "ok") {
    throw new Error(`the entry was refused: ${result.outcome}`);
  }

  return result.entry;
}

async function change(
  tx: Bun.TransactionSQL,
  by: string,
  entry: BudgetCodeView,
  over: Partial<BudgetCodeUpdateInput> = {}
) {
  const ctx = await enter(tx, by, "ssk.budget_codes.manage");

  return updateBudgetCode(tx, ctx, entry.id, {
    name: entry.name,
    status: entry.status,
    rowVersion: entry.rowVersion,
    ...over
  });
}

async function listAs(tx: Bun.TransactionSQL, userId: string) {
  const ctx = await enter(tx, userId, "ssk.budget_codes.read");

  return listBudgetCodes(tx, ctx);
}

const codesOf = (entries: readonly BudgetCodeView[], kind: BudgetCodeKind) =>
  entries.filter((entry) => entry.kind === kind).map((entry) => entry.code);

const lineOf = (fundingSource: string, accountCode: string | null = null) => ({
  component: "transport",
  fundingSource,
  accountCode,
  quantity: "1.00",
  unitLabel: "kali",
  unitPrice: "100000.00"
});

/** A complete order with a cost, in the name of an employee of the department. */
function orderWith(
  tx: Bun.TransactionSQL,
  lines: readonly ReturnType<typeof lineOf>[]
) {
  return readyOrder(
    tx,
    world.users.creatorBidang,
    world.units.bidang,
    [world.employments.execBidang],
    true,
    "Supervisi program Contoh",
    () => ({ lines })
  );
}

/** A cost line written by hand, as a caller that skips the application would. */
function insertLine(
  sp: Bun.TransactionSQL,
  dutyOrderId: string,
  by: string,
  fundingSource: string,
  accountCode: string | null = null
) {
  return sp`
    INSERT INTO awcms_ssk_duty_order_cost_lines
      (tenant_id, duty_order_id, line_no, component, funding_source, account_code,
       quantity, unit_label, unit_price, created_by)
    VALUES (${TENANT}, ${dutyOrderId}::uuid, 9, 'other', ${fundingSource},
            ${accountCode}, 1.00, 'kali', 1.00, ${by}::uuid)
  `;
}

/** The superuser connection in a transaction that is always rolled back: guards fire, RLS does not. */
async function adminRolledBack(
  fn: (tx: Bun.TransactionSQL) => Promise<void>
): Promise<void> {
  await expect(
    getAdminSql().begin(async (tx) => {
      await fn(tx);
      throw new Rollback("rollback");
    })
  ).rejects.toBeInstanceOf(Rollback);
}

suite("ssk shared budget codes: database layer (issue #260, REQ-079)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();

    for (const [key, name, officeCode, employeeNo] of [
      ["dinas", "Admin Contoh 01", "d0", "99700051"],
      ["bidang", "Admin Contoh 02", "bidang", "99700052"],
      ["pkm", "Admin Contoh 03", "pkm", "99700053"],
      ["rs", "Admin Contoh 04", "rs", "99700054"]
    ] as const) {
      admins[key] = (
        await seedPerson({
          name,
          officeCode,
          roles: ["ssk_admin_lembaga"],
          employeeNo
        })
      ).userId;
    }
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  describe("the list", () => {
    test("TST-079-1: an entry the administrator of the dinas adds can be picked in every institution", async () => {
      await rolledBack(async (tx) => {
        const entry = await added(tx);

        expect(entry).toEqual({
          id: entry.id,
          kind: "funding_source",
          code: "CONTOH-A",
          name: "Sumber dana contoh A",
          status: "active",
          rowVersion: 1
        });
        await added(tx, { kind: "account_code", code: "9.9.99.01" });

        for (const [userId, unitId, executor] of institutions()) {
          expect(await listAs(tx, userId)).toContainEqual(entry);

          // `readyOrder` throws when the costs are refused.
          await readyOrder(
            tx,
            userId,
            unitId,
            [executor],
            true,
            "Supervisi program Contoh",
            () => ({ lines: [lineOf("CONTOH-A", "9.9.99.01")] })
          );
        }
      });
    });

    test("funding sources come first, then account codes, each by code; an inactive entry stays in the list", async () => {
      await rolledBack(async (tx) => {
        await added(tx, { kind: "account_code", code: "9.10" });
        await added(tx, { code: "contoh-b" });
        await added(tx, { kind: "account_code", code: "9.1" });

        const inactive = await added(tx, { code: "CONTOH-A" });

        await change(tx, admins.dinas, inactive, { status: "inactive" });
        await added(tx, { code: "CONTOH-C" });

        const entries = await listAs(tx, world.users.creatorPkm);
        const mine = (codes: string[]) =>
          codes.filter((code) => /^(contoh-|9\.1)/i.test(code));

        expect(entries.map((entry) => entry.kind).join()).toMatch(
          /^(funding_source,)+account_code(,account_code)*$/
        );
        expect(mine(codesOf(entries, "funding_source"))).toEqual([
          "CONTOH-A",
          "contoh-b",
          "CONTOH-C"
        ]);
        expect(mine(codesOf(entries, "account_code"))).toEqual(["9.1", "9.10"]);
        expect(entries.find((entry) => entry.id === inactive.id)).toMatchObject(
          {
            status: "inactive",
            rowVersion: 2
          }
        );
      });
    });

    test("TST-079-7: an active code is not listed again in another letter case, nor an inactive one as it is; the other kind has its own codes", async () => {
      await rolledBack(async (tx) => {
        const entry = await added(tx);

        expect(await add(tx, admins.dinas, { code: "contoh-a" })).toEqual({
          outcome: "duplicate_code"
        });
        await change(tx, admins.dinas, entry, { status: "inactive" });
        expect(await add(tx, admins.dinas)).toEqual({
          outcome: "duplicate_code"
        });
        expect(
          await add(tx, admins.dinas, { kind: "account_code" })
        ).toMatchObject({ outcome: "ok" });
      });
    });

    test("TST-079-8: a code added in the wrong letter case is replaced, and the wrong one stays off while the right one is on", async () => {
      await rolledBack(async (tx) => {
        const wrong = await added(tx, { code: "Contoh-a" });
        const off = await change(tx, admins.dinas, wrong, {
          status: "inactive"
        });

        if (off.outcome !== "ok") throw new Error(off.outcome);

        const right = await added(tx);

        // `orderWith` throws when the costs are refused.
        await orderWith(tx, [lineOf(right.code)]);
        expect(
          await change(tx, admins.dinas, off.entry, { status: "active" })
        ).toEqual({ outcome: "duplicate_code" });

        await change(tx, admins.dinas, right, { status: "inactive" });
        expect(
          await change(tx, admins.dinas, off.entry, { status: "active" })
        ).toMatchObject({ outcome: "ok", entry: { status: "active" } });
      });
    });

    test("the name and the status change under the version that was read, and an inactive entry can be active again", async () => {
      await rolledBack(async (tx) => {
        const entry = await added(tx);
        const renamed = await change(tx, admins.dinas, entry, {
          name: "Keterangan baru",
          status: "inactive"
        });

        expect(renamed).toEqual({
          outcome: "ok",
          entry: {
            ...entry,
            name: "Keterangan baru",
            status: "inactive",
            rowVersion: 2
          }
        });
        expect(await change(tx, admins.dinas, entry)).toEqual({
          outcome: "stale"
        });

        if (renamed.outcome !== "ok") return;

        expect(
          await change(tx, admins.dinas, renamed.entry, { status: "active" })
        ).toMatchObject({
          outcome: "ok",
          entry: { status: "active", rowVersion: 3 }
        });
        expect(
          await change(tx, admins.dinas, { ...entry, id: crypto.randomUUID() })
        ).toEqual({ outcome: "not_found" });
      });
    });

    test(`one kind holds at most ${BUDGET_CODES_PER_KIND_MAX} entries, and the other is still open`, async () => {
      await rolledBack(async (tx) => {
        const [before] = (await tx`
          SELECT awcms_ssk_ctx_actor() AS actor
        `) as { actor: string | null }[];

        expect(before!.actor).toBeNull();
        await enter(tx, admins.dinas, "ssk.budget_codes.manage");
        await tx`
          INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
          SELECT ${TENANT}, 'account_code', 'CONTOH.' || n, 'Keterangan', ${admins.dinas}::uuid
          FROM generate_series(
            1,
            ${BUDGET_CODES_PER_KIND_MAX} - (
              SELECT count(*)::int FROM awcms_ssk_budget_codes
              WHERE tenant_id = ${TENANT} AND kind = 'account_code'
            )
          ) AS n
        `;

        expect(
          await add(tx, admins.dinas, {
            kind: "account_code",
            code: "9.9.99.01"
          })
        ).toEqual({ outcome: "list_full" });
        expect(await add(tx, admins.dinas)).toMatchObject({ outcome: "ok" });
      });
    });
  });

  describe("who fills the list (TST-079-2, THR-006)", () => {
    test("an administrator placed in any unit of the dinas may, and nobody of another institution", async () => {
      await rolledBack(async (tx) => {
        const answers: Record<string, boolean> = {};

        for (const [label, userId] of Object.entries({
          ...admins,
          // An employee and an official of the dinas hold no permission for it.
          creatorBidang: world.users.creatorBidang,
          kadis: world.users.kadis
        })) {
          await enter(tx, userId, "ssk.budget_codes.manage");
          answers[label] = await scopeHoldsDinas(tx);
        }

        expect(answers).toEqual({
          dinas: true,
          bidang: true,
          pkm: false,
          rs: false,
          creatorBidang: false,
          kadis: false
        });
      });
    });

    test("the administrator of another institution is refused, by the application and by the database", async () => {
      await rolledBack(async (tx) => {
        const entry = await added(tx);

        for (const by of [admins.pkm, admins.rs]) {
          expect(await add(tx, by, { code: "CONTOH-B" })).toEqual({
            outcome: "scope_denied"
          });
          // The scope comes before the entry: an unknown one answers the same.
          for (const target of [entry, { ...entry, id: crypto.randomUUID() }]) {
            expect(
              await change(tx, by, target, { status: "inactive" })
            ).toEqual({ outcome: "scope_denied" });
          }

          // The same administrator, past the application.
          await enter(tx, by, "ssk.budget_codes.manage");
          await refusedInSavepoint(
            tx,
            (sp) => sp`
              INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
              VALUES (${TENANT}, 'funding_source', 'CONTOH-B', 'Keterangan', ${by}::uuid)
            `,
            /row-level security/
          );

          const touched = (await tx`
            UPDATE awcms_ssk_budget_codes
            SET status = 'inactive', row_version = row_version + 1
            WHERE id = ${entry.id}::uuid
            RETURNING id
          `) as unknown[];

          expect(touched).toEqual([]);
        }

        expect(await listAs(tx, admins.pkm)).toContainEqual(entry);
      });
    });

    test("an entry is written in the caller's own name, and never deleted", async () => {
      await rolledBack(async (tx) => {
        await added(tx);
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_budget_codes (tenant_id, kind, code, name, created_by)
            VALUES (${TENANT}, 'funding_source', 'CONTOH-B', 'Keterangan', ${admins.bidang}::uuid)
          `,
          /row-level security/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`DELETE FROM awcms_ssk_budget_codes`,
          /permission denied/
        );
      });
    });

    test("without an acting user, and from another tenant, the list is empty", async () => {
      await rolledBack(async (tx) => {
        const count = async () =>
          (
            (await tx`
              SELECT count(*)::int AS n FROM awcms_ssk_budget_codes
            `) as { n: number }[]
          )[0]!.n;

        await added(tx);
        expect(await count()).toBeGreaterThan(0);
        await tx`SELECT set_config('ssk.actor_id', '', true)`;
        expect(await count()).toBe(0);
        await enter(tx, admins.dinas, "ssk.budget_codes.manage");
        await tx`SELECT set_config('app.current_tenant_id', ${OTHER_TENANT}, true)`;
        expect(await count()).toBe(0);
      });
    });

    test("the background worker cannot read the list", async () => {
      const [row] = (await getAdminSql()`
        SELECT has_table_privilege('awcms_worker', 'public.awcms_ssk_budget_codes', 'SELECT, INSERT, UPDATE, DELETE') AS any_table,
               has_any_column_privilege('awcms_worker', 'public.awcms_ssk_budget_codes', 'SELECT, INSERT, UPDATE') AS any_column
      `) as { any_table: boolean; any_column: boolean }[];

      expect(row).toEqual({ any_table: false, any_column: false });
    });
  });

  describe("what an entry says never changes", () => {
    test("only the name, the status and the version of an entry change, and it is never deleted, whoever writes", async () => {
      await adminRolledBack(async (tx) => {
        await seedBudgetCodes(tx, {
          tenantId: TENANT,
          createdBy: admins.dinas,
          fundingSources: ["CONTOH-A"]
        });

        const target = tx`tenant_id = ${TENANT} AND code = 'CONTOH-A'`;

        for (const statement of [
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_budget_codes SET code = 'CONTOH-B' WHERE ${target}`,
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_budget_codes SET kind = 'account_code' WHERE ${target}`,
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_budget_codes SET created_by = ${admins.pkm}::uuid WHERE ${target}`,
          (sp: Bun.TransactionSQL) =>
            sp`UPDATE awcms_ssk_budget_codes SET created_at = now() - interval '1 day' WHERE ${target}`,
          (sp: Bun.TransactionSQL) =>
            sp`DELETE FROM awcms_ssk_budget_codes WHERE ${target}`
        ]) {
          await refusedInSavepoint(tx, statement, /BUDGET_CODE_IMMUTABLE/);
        }

        const kept = (await tx`
          UPDATE awcms_ssk_budget_codes
          SET name = 'Keterangan baru', status = 'inactive', row_version = 2
          WHERE ${target}
          RETURNING kind, code, name, status, row_version
        `) as unknown[];

        expect(kept).toEqual([
          {
            kind: "funding_source",
            code: "CONTOH-A",
            name: "Keterangan baru",
            status: "inactive",
            row_version: 2
          }
        ]);
      });
    });

    test("the table refuses what the application would not write", async () => {
      await adminRolledBack(async (tx) => {
        const insert =
          (
            kind: string,
            code: string,
            name = "Keterangan",
            status = "active"
          ) =>
          (sp: Bun.TransactionSQL) => sp`
            INSERT INTO awcms_ssk_budget_codes
              (tenant_id, kind, code, name, status, created_by)
            VALUES (${TENANT}, ${kind}, ${code}, ${name}, ${status}, ${admins.dinas}::uuid)
          `;

        for (const [statement, constraint] of [
          [insert("other", "CONTOH-A"), /_kind_check/],
          [insert("funding_source", "9".repeat(81)), /_code_check/],
          [insert("account_code", "9".repeat(41)), /_code_check/],
          [insert("funding_source", ""), /_code_check/],
          // A line is compared with the code as it is written, so a padded code
          // could never be picked.
          [insert("funding_source", " CONTOH-A"), /_code_check/],
          [insert("funding_source", "CONTOH-A", "  "), /_name_check/],
          [
            insert("funding_source", "CONTOH-A", "n".repeat(161)),
            /_name_check/
          ],
          [
            insert("funding_source", "CONTOH-A", "Keterangan", "deleted"),
            /_status_check/
          ]
        ] as const) {
          await refusedInSavepoint(tx, statement, constraint);
        }

        await insert("funding_source", "9".repeat(80), "n".repeat(160))(tx);
        await insert("account_code", "9".repeat(40))(tx);
      });
    });
  });

  describe("the cost lines of an order (TST-079-3, TST-079-4, TST-079-5)", () => {
    test("TST-079-3: a code outside the list is refused by the application, which names the line, and by the database", async () => {
      await rolledBack(async (tx) => {
        await added(tx);
        await added(tx, { kind: "account_code", code: "9.9.99.01" });

        const inactive = await added(tx, { code: "CONTOH-LAMA" });

        await change(tx, admins.dinas, inactive, { status: "inactive" });

        const order = await orderWith(tx, [lineOf("CONTOH-A", "9.9.99.01")]);
        const by = world.users.creatorBidang;

        expect(
          await writeCosts(tx, by, order.id, order.rowVersion, {
            lines: [
              lineOf("CONTOH-A"),
              lineOf("CONTOH-B"),
              lineOf("CONTOH-LAMA", "9.9.99.02")
            ]
          })
        ).toEqual({
          outcome: "invalid",
          fields: [
            {
              field: "lines.1.fundingSource",
              message: DUTY_MESSAGES.fundingNotListed
            },
            {
              field: "lines.2.fundingSource",
              message: DUTY_MESSAGES.fundingNotListed
            },
            {
              field: "lines.2.accountCode",
              message: DUTY_MESSAGES.accountNotListed
            }
          ]
        });

        // The same writer, past the application.
        await enter(tx, by, "ssk.duty_costs.update");

        for (const [funding, account] of [
          ["CONTOH-B", null],
          ["CONTOH-LAMA", null],
          ["contoh-a", null],
          // A code counts for its own kind only.
          ["9.9.99.01", null],
          ["CONTOH-A", "9.9.99.02"],
          ["CONTOH-A", "CONTOH-A"]
        ] as const) {
          await refusedInSavepoint(
            tx,
            (sp) => insertLine(sp, order.id, by, funding, account),
            /BUDGET_CODE_NOT_LISTED/
          );
        }

        await insertLine(tx, order.id, by, "CONTOH-A", "9.9.99.01");
      });
    });

    test("TST-079-3: a code on the list of another tenant does not count", async () => {
      await adminRolledBack(async (tx) => {
        await tx`
          INSERT INTO awcms_tenants (id, tenant_code, tenant_name, legal_name, status, default_locale, default_theme)
          VALUES (${OTHER_TENANT}, 'ssk-ap-b', 'ssk-ap-b Name', 'ssk-ap-b Legal', 'active', 'en', 'light')
        `;
        const [other] = (await tx`
          WITH profile AS (
            INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
            VALUES (${OTHER_TENANT}, 'person', 'Admin Contoh 99') RETURNING id
          ), identity AS (
            INSERT INTO awcms_identities (tenant_id, profile_id, login_identifier, password_hash)
            SELECT ${OTHER_TENANT}, id, 'bc-other@example.test', 'x' FROM profile RETURNING id
          )
          INSERT INTO awcms_tenant_users (tenant_id, identity_id)
          SELECT ${OTHER_TENANT}, id FROM identity RETURNING id
        `) as { id: string }[];

        await seedBudgetCodes(tx, {
          tenantId: OTHER_TENANT,
          createdBy: other!.id,
          fundingSources: ["CONTOH-LAIN"]
        });

        const order = await orderWith(tx, [lineOf("Sumber Contoh")]);
        const by = world.users.creatorBidang;

        await refusedInSavepoint(
          tx,
          (sp) => insertLine(sp, order.id, by, "CONTOH-LAIN"),
          /BUDGET_CODE_NOT_LISTED/
        );
      });
    });

    test("TST-079-4: a deactivated entry can no longer be picked, and what already names it stays", async () => {
      await rolledBack(async (tx) => {
        const entry = await added(tx);
        const by = world.users.creatorBidang;
        const draft = await orderWith(tx, [lineOf("CONTOH-A")]);
        const sent = await readyOrder(
          tx,
          world.users.creatorPkm,
          world.units.pkm,
          [world.employments.execPkm],
          true,
          "Pembinaan Contoh",
          () => ({ lines: [lineOf("CONTOH-A")] })
        );

        expect(
          await submit(tx, world.users.creatorPkm, sent.id, sent.rowVersion)
        ).toMatchObject({ outcome: "ok" });
        await change(tx, admins.dinas, entry, { status: "inactive" });

        // The draft still shows the line, and cannot be saved with it again.
        const kept = await readCosts(
          tx,
          await enter(tx, by, "ssk.duty_costs.read"),
          draft.id
        );

        expect(kept!.lines.map((line) => line.fundingSource)).toEqual([
          "CONTOH-A"
        ]);
        expect(
          await writeCosts(tx, by, draft.id, draft.rowVersion, {
            lines: [lineOf("CONTOH-A")]
          })
        ).toMatchObject({
          outcome: "invalid",
          fields: [{ field: "lines.0.fundingSource" }]
        });

        // The order in review goes on: nobody checks its codes again.
        expect(
          await decideAs(tx, world.users.kepalaTu, sent.id, "approve")
        ).toMatchObject({ outcome: "ok" });
      });
    });

    test("TST-079-5: a draft that names a deactivated entry cannot be submitted, and the refusal names the line", async () => {
      await rolledBack(async (tx) => {
        await added(tx);

        const account = await added(tx, {
          kind: "account_code",
          code: "9.9.99.01"
        });
        const second = await added(tx, { code: "CONTOH-B" });
        const by = world.users.creatorBidang;
        const order = await orderWith(tx, [
          lineOf("CONTOH-A", "9.9.99.01"),
          lineOf("CONTOH-B")
        ]);

        await change(tx, admins.dinas, account, { status: "inactive" });

        const off = await change(tx, admins.dinas, second, {
          status: "inactive"
        });

        expect(await submit(tx, by, order.id, order.rowVersion)).toEqual({
          outcome: "invalid",
          fields: [
            {
              field: "lines.0.accountCode",
              message: DUTY_MESSAGES.accountNotListed
            },
            {
              field: "lines.1.fundingSource",
              message: DUTY_MESSAGES.fundingNotListed
            }
          ]
        });

        // Active again, or another code picked: the order can go.
        if (off.outcome !== "ok") throw new Error(off.outcome);

        await change(tx, admins.dinas, off.entry, { status: "active" });

        const picked = await writeCosts(tx, by, order.id, order.rowVersion, {
          lines: [lineOf("CONTOH-A"), lineOf("CONTOH-B")]
        });

        if (picked.outcome !== "ok") throw new Error(picked.outcome);

        expect(
          await submit(tx, by, order.id, picked.costs.rowVersion)
        ).toMatchObject({ outcome: "ok" });
      });
    });

    test("an entry that is deactivated while the costs are being saved is refused by the database, and the answer still names the line", async () => {
      const admin = getAdminSql();
      const by = world.users.creatorBidang;

      await seedBudgetCodes(admin, {
        tenantId: TENANT,
        createdBy: admins.dinas,
        fundingSources: ["CONTOH-RACE"]
      });

      const inRequest = <T>(fn: (tx: Bun.TransactionSQL) => Promise<T>) =>
        withTenantOrThrow(getRuntimeSql(), TENANT, fn);
      const order = await inRequest((tx) =>
        orderWith(tx, [lineOf("CONTOH-RACE")])
      );
      let answer: ReturnType<typeof writeCosts> | undefined;

      // The save has checked the list and waits for a line of the order; meanwhile the
      // entry goes inactive.
      await admin.begin(async (tx) => {
        await tx`
          SELECT id FROM awcms_ssk_duty_order_cost_lines
          WHERE duty_order_id = ${order.id}::uuid FOR UPDATE
        `;
        answer = inRequest((request) =>
          writeCosts(request, by, order.id, order.rowVersion, {
            lines: [lineOf("Sumber Contoh"), lineOf("CONTOH-RACE")]
          })
        );
        // Read below; a refusal before that must not end the test run.
        answer.catch(() => {});

        for (let tries = 0, waiting = 0; waiting === 0; tries += 1) {
          if (tries === 200) {
            throw new Error("the save does not wait for the line");
          }

          await Bun.sleep(50);

          const [row] = (await admin`
            SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
          `) as { n: number }[];

          waiting = row!.n;
        }

        await tx`
          UPDATE awcms_ssk_budget_codes
          SET status = 'inactive', row_version = row_version + 1
          WHERE tenant_id = ${TENANT} AND code = 'CONTOH-RACE'
        `;
      });

      expect(await answer!).toEqual({
        outcome: "invalid",
        fields: [
          {
            field: "lines.1.fundingSource",
            message: DUTY_MESSAGES.fundingNotListed
          }
        ]
      });
    });
  });
});
