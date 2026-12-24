/**
 * Issuing, numbering and revoking documents of Satu Sehat Kobar, database layer
 * (issue S1/19).
 *
 * Runs the application code of issuing and revoking as the runtime role of an
 * ephemeral, fully migrated database with FORCE row level security in force, and
 * attacks the same tables with statements that skip the application, to prove the
 * database refuses what the application never sends. Tests that change the world of
 * offices run in a superuser transaction that is rolled back, with the same
 * application code and the same guards.
 *
 * Tests, by catalogue id (docs/ssk/katalog/kebutuhan.md):
 *   TST-023-1  two operators issue two ST of the same unit at the same time: two
 *              different numbers (a real concurrency test, two committed transactions).
 *   TST-023-2  an order that is not approved issues nothing and spends no number.
 *   TST-024-1  the number of a revoked ST is not reused: the next one follows it.
 *   TST-024-2  the number book shows the revoked number as void, with its reason.
 *   TST-025-1  an ST keeps the template version it was issued with.
 *   TST-025-2  the application role cannot change the content of an issued document.
 *   TST-026-1  an order with a cost and three executors: one ST and three SPD.
 *   TST-026-2  an order without a cost: only the ST.
 *   TST-028-1  the final approver revokes with a reason; the print form says DICABUT.
 *   TST-028-2  an operator without the final office cannot revoke.
 *   TST-049-1  the letterhead of a puskesmas ST names the government, the health
 *              office and the puskesmas, the last one in bold.
 *   TST-049-2  an SPD has a back sheet with the arrival and departure columns (that it
 *              is the second of two pages: `tests/ssk-mock/ssk-letter-print.e2e.ts`).
 *   TST-049-3  the ten numbered rows of an SPD, filled from the approved round.
 *   TST-049-4  parts I to VIII of the back sheet, in order.
 *   TST-049-5  Dasar, Kepada and Untuk of an ST, in order (the page count is there too).
 *   TST-034-4  the letter office sees the account of an SPD and no amount.
 *   TST-050-1  an SPD names the registered signer and the ST names the head.
 *   TST-050-2  without a registered signer nothing is issued and no number is spent.
 *   TST-078-1  a position an administrator records is on the ST and the SPD.
 *   TST-078-2  a later position leaves an issued letter as it was.
 *   TST-078-6  after a transfer the former position is not printed.
 *   TST-078-7  an acting head from another institution signs with their rank, and the
 *              letter office reads no other position of that institution.
 *   ALG-007 6  a signer whose last day is still to come keeps number and rank, also
 *              when they already work elsewhere as well.
 *   TST-080-1  the letters of a puskesmas carry the logo of the region at the left.
 *   TST-080-2  a puskesmas prints its own logo at the right; no other letter has it.
 *   TST-080-6  an issued letter keeps its logos when they are replaced or taken off.
 *   TST-080-8  every logo has a text that names whose it is (how a letter with logos
 *              looks: `tests/ssk-mock/ssk-letter-print.e2e.ts`).
 * And every guard of `sql/9021` attacked with a statement that must fail: a gap, a
 * counter that goes down, a number deleted or changed or reused, a number void
 * without its revoked document, a revocation by someone else, SOD-04.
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
  approveAllAs,
  dayAt,
  employmentOf,
  endEmployment,
  endRequest,
  enter,
  fill,
  hire,
  makeDraft,
  readyOrder,
  recordPosition,
  refusedInSavepoint,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  seedOfficeHolder,
  seedPerson,
  seedPlainOffice,
  submit,
  TENANT,
  transfer,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { seedBudgetCodes } from "./ssk-budget-code-fixtures";
import { seedDocumentNumber } from "./ssk-issuance-fixtures";
import { seedPublishedTemplate } from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import { STANDARD_BLOCKS } from "../../src/lib/ui/ssk-template-screen";
import { pngImage } from "../support/ssk-logo-image";
import {
  getDocumentView,
  listDocumentsOfOrder,
  listNumberLedger
} from "../../src/modules/ssk/application/document-directory";
import {
  issueDocuments,
  revokeDocument,
  type IssueOutcome
} from "../../src/modules/ssk/application/document-issue";
import { readDocumentForPrint } from "../../src/modules/ssk/application/document-print";
import { getDutyOrderTimeline } from "../../src/modules/ssk/application/duty-order-directory";
import {
  retireLogo,
  uploadLogo
} from "../../src/modules/ssk/application/logo-directory";
import { renderDocumentHtml } from "../../src/modules/ssk/domain/document-print";
import { BLANK } from "../../src/modules/ssk/domain/letter-forms";

const suite = integrationEnabled ? describe : describe.skip;

const DATED_ON = "2027-02-03";
const REASON = "Tanggal pelaksanaan salah tercetak.";
const ISSUED_EVENT = {
  kind: "issued",
  actorLabel: "Operator surat",
  summary: "Dokumen diterbitkan",
  reason: null
} as const;

/** The standard structure of the two letters, as the template screen offers it. */
const ST_BLOCKS = STANDARD_BLOCKS.st.map((kind) => ({ kind }));
const SPD_BLOCKS = STANDARD_BLOCKS.spd.map((kind) => ({ kind }));

/** Two account codes: one that both executors share, one of the first executor only. */
const SHARED_ACCOUNT = "CONTOH.5.1.02.04.01.0001";
const OWN_ACCOUNT = "CONTOH.5.1.02.04.01.0003";

let world: ApprovalWorld;
let stTemplateId = "";
let spdTemplateId = "";
/** Employees of the bidang who are neither officials nor creators: executors of an order. */
let bidangExecutors: string[] = [];
let adminDinas = "";
let adminPkm = "";
let adminRs = "";
let operatorPkm = "";

async function seedBidangExecutor(
  name: string,
  employeeNo: string
): Promise<string> {
  const sql = getAdminSql();
  const office = (await sql`
    SELECT id FROM awcms_offices WHERE tenant_id = ${TENANT} AND office_code = 'bidang'
  `) as { id: string }[];
  const profile = (await sql`
    INSERT INTO awcms_profiles (tenant_id, profile_type, display_name)
    VALUES (${TENANT}, 'person', ${name})
    RETURNING id
  `) as { id: string }[];
  const employment = (await sql`
    INSERT INTO awcms_hr_employments (tenant_id, profile_id, employee_no, hired_on)
    VALUES (${TENANT}, ${profile[0]!.id}::uuid, ${employeeNo}, '2026-01-01')
    RETURNING id
  `) as { id: string }[];

  await sql`
    INSERT INTO awcms_hr_employment_terms
      (tenant_id, employment_id, office_id, employment_type, status, effective_from, job_title)
    VALUES (${TENANT}, ${employment[0]!.id}::uuid, ${office[0]!.id}::uuid, 'permanent',
            'active', '2026-01-01', 'Pengelola Program Contoh')
  `;

  return employment[0]!.id;
}

/** The position of `userId`, there before the first test. */
async function seedPosition(
  userId: string,
  unitId: string,
  rankGrade: string,
  travelClass: string
): Promise<void> {
  await getAdminSql()`
    INSERT INTO awcms_ssk_staff_positions
      (tenant_id, employment_id, unit_id, rank_grade, position_title, travel_class,
       effective_from, created_by)
    SELECT ${TENANT}, e.id, ${unitId}::uuid, ${rankGrade}, 'Pengelola Program Contoh',
           ${travelClass}, '2026-01-01', ${world.users.auditor}::uuid
    FROM awcms_hr_employments e
    WHERE e.tenant_id = ${TENANT} AND e.tenant_user_id = ${userId}::uuid
  `;
}

/** A superuser transaction that is always rolled back, for the tests that change the offices. */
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

/**
 * Submits an order of the bidang and approves it by the whole flow of its unit:
 * head, secretary, (finance when there is a cost), final.
 */
async function approve(
  tx: Bun.TransactionSQL,
  order: { id: string; rowVersion: number },
  withCost = false
): Promise<{ id: string; rowVersion: number }> {
  const submitted = await submit(
    tx,
    world.users.creatorBidang,
    order.id,
    order.rowVersion
  );

  if (submitted.outcome !== "ok") {
    throw new Error(`submit refused: ${JSON.stringify(submitted)}`);
  }

  const chain = [world.users.headBidang, world.users.sekretaris];

  if (withCost) {
    chain.push(world.users.keuanganDinas);
  }

  chain.push(world.users.kadis);
  await approveAllAs(tx, order.id, chain);

  const rows = (await tx`
    SELECT row_version::int AS row_version FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
  `) as { row_version: number }[];

  return { id: order.id, rowVersion: rows[0]!.row_version };
}

/** A complete order written, submitted and approved. */
async function approvedOrder(
  tx: Bun.TransactionSQL,
  options: {
    withCost?: boolean;
    executors?: string[];
    title?: string;
    costsOf?: Parameters<typeof readyOrder>[6];
  } = {}
): Promise<{ id: string; rowVersion: number }> {
  const executors = options.executors ?? [world.employments.execBidang];
  const order = await readyOrder(
    tx,
    world.users.creatorBidang,
    world.units.bidang,
    executors,
    options.withCost ?? false,
    options.title,
    options.costsOf
  );

  return approve(tx, order, options.withCost);
}

/** Of a test whose own COMMIT ends the request, and so has to run the rules kept for it. */
const COMMITS = { commits: true };

async function issue(
  tx: Bun.TransactionSQL,
  order: { id: string; rowVersion: number },
  by = world.users.operatorDinas,
  { commits } = { commits: false }
): Promise<IssueOutcome> {
  const ctx = await enter(tx, by, "ssk.documents.publish");
  const result = await issueDocuments(tx, ctx, order.id, {
    datedOn: DATED_ON,
    rowVersion: order.rowVersion
  });

  if (!commits) await endRequest(tx);

  return result;
}

async function issued(
  tx: Bun.TransactionSQL,
  options: Parameters<typeof approvedOrder>[1] = {}
) {
  const order = await approvedOrder(tx, options);
  const result = await issue(tx, order);

  if (result.outcome !== "ok") {
    throw new Error(`issue refused: ${JSON.stringify(result)}`);
  }

  return { order, documents: result.documents };
}

async function revoke(
  tx: Bun.TransactionSQL,
  by: string,
  documentId: string,
  reason = REASON,
  { commits } = { commits: false }
) {
  const ctx = await enter(tx, by, "ssk.documents.revoke");
  const result = await revokeDocument(tx, ctx, documentId, reason);

  if (!commits) await endRequest(tx);

  return result;
}

/** What the timeline of an order says about its letters, as its creator reads it. */
async function letterEvents(tx: Bun.TransactionSQL, orderId: string) {
  const ctx = await enter(
    tx,
    world.users.creatorBidang,
    "ssk.duty_orders.read"
  );
  const { events } = await getDutyOrderTimeline(tx, ctx, orderId);

  return events
    .filter(
      (event) => !["created", "submitted", "decision"].includes(event.kind)
    )
    .map(({ kind, actorLabel, summary, reason }) => ({
      kind,
      actorLabel,
      summary,
      reason
    }));
}

async function numberCount(tx: Bun.SQL): Promise<number> {
  const rows = (await tx`
    SELECT count(*)::int AS n FROM awcms_ssk_document_numbers
  `) as { n: number }[];

  return rows[0]!.n;
}

async function printHtml(
  tx: Bun.TransactionSQL,
  by: string,
  documentId: string
): Promise<string> {
  const ctx = await enter(tx, by, "ssk.documents.read");
  const document = await readDocumentForPrint(tx, ctx, documentId);

  if (!document) {
    throw new Error("document not readable");
  }

  return renderDocumentHtml(document.snapshot, {
    revoked: document.status === "revoked",
    pictures: document.pictures
  });
}

/**
 * The puskesmas registers officials of another institution by decree: an acting holder
 * comes before the definitive one.
 */
async function actForPkm(
  tx: Bun.TransactionSQL,
  holders: readonly (readonly [roleKey: string, userId: string])[]
): Promise<void> {
  await enter(tx, adminPkm, "ssk.office_holders.assign");

  for (const [roleKey, userId] of holders) {
    await tx`
      INSERT INTO awcms_ssk_office_holders
        (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
         effective_from, effective_to, created_by)
      VALUES (${TENANT}, ${world.units.pkm}::uuid, ${roleKey}, ${userId}::uuid,
              'acting_vacant', 'SK Contoh 09', now() - interval '1 day',
              '2099-01-01T00:00:00Z', ${adminPkm}::uuid)
    `;
  }
}

/** The ST of an order written by `creator` in the puskesmas, approved by `approvers` in turn. */
async function issuedByPkm(
  tx: Bun.TransactionSQL,
  approvers: string[],
  creator = world.users.creatorPkm,
  unitId = world.units.pkm,
  executor = world.employments.execPkm
): Promise<string> {
  const ready = await readyOrder(tx, creator, unitId, [executor], false);
  const submitted = await submit(tx, creator, ready.id, ready.rowVersion);

  expect(submitted.outcome).toBe("ok");
  await approveAllAs(tx, ready.id, approvers);

  const [order] = (await tx`
    SELECT row_version::int AS row_version FROM awcms_ssk_duty_orders
    WHERE id = ${ready.id}::uuid
  `) as { row_version: number }[];
  const result = await issue(
    tx,
    { id: ready.id, rowVersion: order!.row_version },
    operatorPkm
  );

  if (result.outcome !== "ok") {
    throw new Error(`issue refused: ${JSON.stringify(result)}`);
  }

  return result.documents[0]!.id;
}

/** The printed ST of an order of the puskesmas that `approver` and then `signer` approve. */
async function letterOfPkm(
  tx: Bun.TransactionSQL,
  approver: string,
  signer: string
): Promise<string> {
  return printHtml(tx, operatorPkm, await issuedByPkm(tx, [approver, signer]));
}

/** Every part is on the page, each after the one before it. */
function expectInOrder(html: string, parts: readonly string[]): void {
  let from = 0;

  for (const part of parts) {
    const at = html.indexOf(part, from);

    if (at < 0) {
      throw new Error(`not on the page, or before position ${from}: ${part}`);
    }

    from = at + part.length;
  }
}

suite("ssk issuance, numbering and revocation: database layer (S1/19)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();
    await seedBudgetCodes(getAdminSql(), {
      tenantId: TENANT,
      createdBy: world.users.auditor,
      accountCodes: [SHARED_ACCOUNT, OWN_ACCOUNT]
    });
    await seedPlainOffice("luar");
    stTemplateId = await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis,
      effectiveFrom: "2026-01-01",
      blocks: ST_BLOCKS
    });
    spdTemplateId = await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis,
      documentType: "spd",
      effectiveFrom: "2026-01-01",
      blocks: SPD_BLOCKS,
      signerTitle: "Pejabat Pembuat Komitmen"
    });
    bidangExecutors = [
      world.employments.execBidang,
      await seedBidangExecutor("Pelaksana Contoh 11", "990000000000000111"),
      await seedBidangExecutor("Pelaksana Contoh 12", "990000000000000112")
    ];
    adminDinas = (
      await seedPerson({
        name: "Admin Contoh 01",
        officeCode: "d0",
        roles: ["ssk_admin_lembaga"],
        employeeNo: "99700031"
      })
    ).userId;
    adminPkm = (
      await seedPerson({
        name: "Admin Contoh 02",
        officeCode: "pkm",
        roles: ["ssk_admin_lembaga"],
        employeeNo: "99700032"
      })
    ).userId;
    adminRs = (
      await seedPerson({
        name: "Admin Contoh 03",
        officeCode: "rs",
        roles: ["ssk_admin_lembaga"],
        employeeNo: "99700034"
      })
    ).userId;
    operatorPkm = (
      await seedPerson({
        name: "Operator Contoh 02",
        officeCode: "pkm",
        roles: ["ssk_operator_surat"],
        employeeNo: "99700033"
      })
    ).userId;
    // The signer of the travel orders of the dinas (OD-04): the commitment officer.
    await seedOfficeHolder(
      world.units.d0,
      world.users.plhBidang,
      world.users.auditor,
      "commitment_officer"
    );
    // The first executor and the head of the dinas have a recorded position; the
    // other executors have none, as every person has on a new server.
    await seedPosition(
      world.users.execBidang,
      world.units.bidang,
      "Penata (III/c)",
      "C"
    );
    await seedPosition(
      world.users.kadis,
      world.units.d0,
      "Pembina Tk. I (IV/b)",
      "B"
    );
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  // --- TST-026: what an issue writes ------------------------------------------------------

  describe("what issuing writes (REQ-023, REQ-026)", () => {
    test("TST-026-2: an order without a cost has the ST and nothing else; the order is issued", async () => {
      await rolledBack(async (tx) => {
        const { order, documents } = await issued(tx);

        expect(documents).toHaveLength(1);
        expect(documents[0]).toMatchObject({
          documentType: "st",
          memberId: null,
          status: "issued",
          datedOn: DATED_ON,
          templateVersion: 1,
          signedFile: null,
          replacement: null,
          revokeReason: null
        });
        expect(documents[0]!.number).toMatch(
          /^CONTOH\/\d{3}\/DNS\/\d{4}$|^CONTOH\/\d{3}\/BID\/\d{4}$/
        );

        const rows = (await tx`
          SELECT status, row_version::int AS row_version
          FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
        `) as { status: string; row_version: number }[];

        expect(rows[0]).toEqual({
          status: "issued",
          row_version: order.rowVersion + 1
        });
      });
    });

    test("TST-026-1: an order with a cost and three executors has one ST and three SPD, numbered in sequence", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx, {
          withCost: true,
          executors: bidangExecutors
        });

        expect(documents.map((document) => document.documentType)).toEqual([
          "st",
          "spd",
          "spd",
          "spd"
        ]);
        expect(
          new Set(documents.slice(1).map((document) => document.memberId)).size
        ).toBe(3);
        expect(new Set(documents.map((document) => document.number)).size).toBe(
          4
        );

        // The three travel orders take consecutive values of their own series.
        const values = (await tx`
          SELECT n.value::int AS value
          FROM awcms_ssk_documents d
          JOIN awcms_ssk_document_numbers n ON n.id = d.number_id
          WHERE d.duty_order_id = ${documents[0]!.dutyOrderId}::uuid
            AND d.document_type = 'spd'
          ORDER BY n.value
        `) as { value: number }[];

        expect(values[2]!.value - values[0]!.value).toBe(2);

        // The order was issued once, however many letters it has (REQ-013).
        expect(await letterEvents(tx, documents[0]!.dutyOrderId)).toEqual([
          ISSUED_EVENT
        ]);
      });
    });

    test("TST-026-1: the ST and the three SPD are kept once their issue commits, and one committed revocation ends them all", async () => {
      // As in production: every request is a transaction of its own that is closed.
      const request = <T>(fn: (tx: Bun.TransactionSQL) => Promise<T>) =>
        withTenantOrThrow(getRuntimeSql(), TENANT, fn);
      const executors: string[] = [];

      // People of its own: an order that a failure here leaves behind stops no other test.
      for (const last of [1, 2, 3]) {
        const person = await seedPerson({
          name: `Pegawai Contoh Bertiga 0${last}`,
          officeCode: "bidang",
          roles: ["ssk_pegawai"],
          employeeNo: `9970004${last}`
        });

        executors.push(person.employmentId);
      }

      const order = await request((tx) =>
        approvedOrder(tx, {
          withCost: true,
          executors,
          title: "Perjalanan Contoh Bertiga"
        })
      );
      const result = await request((tx) =>
        issue(tx, order, world.users.operatorDinas, COMMITS)
      );

      if (result.outcome !== "ok") {
        throw new Error(`issue refused: ${JSON.stringify(result)}`);
      }

      const kept = async () =>
        (await getAdminSql()`
          SELECT d.document_type, d.status, n.status AS number_status,
                 (n.value - min(n.value) OVER (PARTITION BY n.sequence_id))::int AS step,
                 (s.last_value = max(n.value) OVER (PARTITION BY n.sequence_id)) AS counter_is_highest
          FROM awcms_ssk_documents d
          JOIN awcms_ssk_document_numbers n ON n.id = d.number_id
          JOIN awcms_ssk_number_sequences s ON s.id = n.sequence_id
          WHERE d.duty_order_id = ${order.id}::uuid
          ORDER BY d.document_type DESC, n.value
        `) as Record<string, unknown>[];
      const letters = (status: string, numberStatus: string) =>
        (
          [
            ["st", 0],
            ["spd", 0],
            ["spd", 1],
            ["spd", 2]
          ] as const
        ).map(([documentType, step]) => ({
          document_type: documentType,
          status,
          number_status: numberStatus,
          step,
          counter_is_highest: true
        }));

      expect(await kept()).toEqual(letters("issued", "issued"));

      // Revoking the ST ends the three SPD and the order with it, in one transaction.
      const revoked = await request((tx) =>
        revoke(tx, world.users.kadis, result.documents[0]!.id, REASON, COMMITS)
      );

      expect(revoked.outcome).toBe("ok");
      expect(await kept()).toEqual(letters("revoked", "void"));

      const rows = (await getAdminSql()`
        SELECT status FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
      `) as { status: string }[];

      expect(rows[0]!.status).toBe("revoked");
    });
  });

  // --- TST-023 ------------------------------------------------------------------------------

  describe("numbering (REQ-023, REQ-024; ALG-004)", () => {
    test("TST-023-1: two operators issue two ST of the same unit at the same time and get two different numbers", async () => {
      // Two committed orders, then two committed transactions that run together.
      const orders = [
        await withTenantOrThrow(getRuntimeSql(), TENANT, (tx) =>
          approvedOrder(tx, { title: "Perjalanan Contoh Satu" })
        ),
        await withTenantOrThrow(getRuntimeSql(), TENANT, (tx) =>
          approvedOrder(tx, { title: "Perjalanan Contoh Dua" })
        )
      ];
      const results = await Promise.all(
        orders.map((order) =>
          withTenantOrThrow(getRuntimeSql(), TENANT, (tx) =>
            issue(tx, order, world.users.operatorDinas, COMMITS)
          )
        )
      );

      for (const result of results) {
        expect(result.outcome).toBe("ok");
      }

      const numbers = results.map((result) =>
        result.outcome === "ok" ? result.documents[0]!.number : ""
      );

      expect(new Set(numbers).size).toBe(2);

      // The series has no gap: its counter is its highest number and every value
      // from one to the counter exists exactly once.
      const series = (await getAdminSql()`
        SELECT s.last_value::int AS last_value,
               count(n.id)::int AS written,
               count(DISTINCT n.value)::int AS distinct_values,
               min(n.value)::int AS first_value, max(n.value)::int AS highest
        FROM awcms_ssk_number_sequences s
        JOIN awcms_ssk_document_numbers n ON n.sequence_id = s.id
        WHERE s.tenant_id = ${TENANT} AND s.document_type = 'st'
        GROUP BY s.id, s.last_value
      `) as {
        last_value: number;
        written: number;
        distinct_values: number;
        first_value: number;
        highest: number;
      }[];

      for (const row of series) {
        expect(row.first_value).toBe(1);
        expect(row.highest).toBe(row.last_value);
        expect(row.written).toBe(row.last_value);
        expect(row.distinct_values).toBe(row.written);
      }
    });

    test("TST-023-2: an order that is not approved issues nothing and spends no number", async () => {
      await rolledBack(async (tx) => {
        const order = await readyOrder(
          tx,
          world.users.creatorBidang,
          world.units.bidang,
          [world.employments.execBidang],
          false
        );
        const submitted = await submit(
          tx,
          world.users.creatorBidang,
          order.id,
          order.rowVersion
        );

        expect(submitted.outcome).toBe("ok");

        const before = await numberCount(tx);
        const result = await issue(tx, {
          id: order.id,
          rowVersion: order.rowVersion + 1
        });

        expect(result.outcome).not.toBe("ok");
        expect(await numberCount(tx)).toBe(before);
      });
    });

    test("a stale row version is refused and spends no number", async () => {
      await rolledBack(async (tx) => {
        const order = await approvedOrder(tx);
        const before = await numberCount(tx);
        const result = await issue(tx, {
          id: order.id,
          rowVersion: order.rowVersion - 1
        });

        expect(result.outcome).toBe("stale");
        expect(await numberCount(tx)).toBe(before);
      });
    });

    test("an order cannot be issued twice", async () => {
      await rolledBack(async (tx) => {
        const { order } = await issued(tx);
        const again = await issue(tx, {
          id: order.id,
          rowVersion: order.rowVersion + 1
        });

        expect(again.outcome).toBe("not_approved");
      });
    });

    test("SOD-04: whoever decided on the order cannot issue its documents, and no number is spent", async () => {
      await adminRolledBack(async (tx) => {
        // The final approver also holds the letter office's role in this test.
        await tx`
          INSERT INTO awcms_access_policies (tenant_id, tenant_user_id, role_id, scope_id)
          SELECT ${TENANT}, ${world.users.kadis}::uuid, r.id, ${TENANT}
          FROM awcms_roles r
          WHERE r.tenant_id = ${TENANT} AND r.role_code = 'ssk_operator_surat'
        `;

        const order = await approvedOrder(tx);
        const before = await numberCount(tx);
        const result = await issue(tx, order, world.users.kadis);

        expect(result.outcome).toBe("self_decision");
        expect(await numberCount(tx)).toBe(before);
      });
    });

    test("TST-024-1: the number of a revoked ST is not reused; the next ST follows it", async () => {
      await rolledBack(async (tx) => {
        const first = await issued(tx, { title: "Perjalanan Contoh Pertama" });
        const second = await issued(tx, { title: "Perjalanan Contoh Kedua" });
        const valueOf = async (documentId: string) =>
          (
            (await tx`
              SELECT n.value::int AS value FROM awcms_ssk_documents d
              JOIN awcms_ssk_document_numbers n ON n.id = d.number_id
              WHERE d.id = ${documentId}::uuid
            `) as { value: number }[]
          )[0]!.value;
        const firstValue = await valueOf(first.documents[0]!.id);

        expect(await valueOf(second.documents[0]!.id)).toBe(firstValue + 1);

        const revoked = await revoke(
          tx,
          world.users.kadis,
          first.documents[0]!.id
        );

        expect(revoked.outcome).toBe("ok");

        const third = await issued(tx, { title: "Perjalanan Contoh Ketiga" });

        expect(await valueOf(third.documents[0]!.id)).toBe(firstValue + 2);
        expect(third.documents[0]!.number).not.toBe(first.documents[0]!.number);
      });
    });

    test("TST-024-2: the auditor reads the revoked number as void, with its reason", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);
        const revoked = await revoke(tx, world.users.kadis, documents[0]!.id);

        expect(revoked.outcome).toBe("ok");

        const ctx = await enter(tx, world.users.auditor, "ssk.documents.read");
        const page = await listNumberLedger(
          tx,
          ctx,
          { search: null, year: null, documentType: "st", limit: 50 },
          null
        );
        const entry = page.items.find(
          (item) => item.formatted === documents[0]!.number
        );

        expect(entry).toMatchObject({
          status: "void",
          voidReason: REASON,
          documentType: "st",
          documentId: documents[0]!.id
        });
      });
    });
  });

  // --- TST-025 ------------------------------------------------------------------------------

  describe("a document is frozen (REQ-025)", () => {
    test("TST-025-1: an ST keeps the template version it was issued with", async () => {
      await adminRolledBack(async (tx) => {
        const { documents } = await issued(tx);
        const before = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[0]!.id
        );

        expect(documents[0]!.templateVersion).toBe(1);

        // A second version of the template is published afterwards.
        await seedPublishedTemplate(tx, {
          tenantId: TENANT,
          drafter: world.users.auditor,
          publisher: world.users.kadis,
          effectiveFrom: "2027-01-01",
          blocks: [{ kind: "heading", text: "SURAT TUGAS BARU" }]
        });

        const view = await getDocumentView(
          tx,
          await enter(tx, world.users.operatorDinas, "ssk.documents.read"),
          documents[0]!.id
        );
        const after = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[0]!.id
        );

        expect(view!.templateVersion).toBe(1);
        expect(after).toBe(before);
        expect(after).not.toContain("SURAT TUGAS BARU");
      });
    });

    test("TST-025-2: the application role cannot change the content of an issued document", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);

        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents
            SET content_snapshot = '{"nomor":"X"}'::jsonb
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /content of an issued document/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents SET dated_on = '2027-03-01'
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /content of an issued document/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents SET template_id = ${spdTemplateId}::uuid
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /content of an issued document/
        );
      });
    });
  });

  // --- TST-028 ------------------------------------------------------------------------------

  describe("revocation (REQ-028; ALG-002)", () => {
    test("TST-028-1: the final approver revokes an ST with a reason; the order is revoked and the print says DICABUT", async () => {
      await rolledBack(async (tx) => {
        const { order, documents } = await issued(tx, { withCost: true });

        const revoked = await revoke(tx, world.users.kadis, documents[0]!.id);

        expect(revoked.outcome).toBe("ok");

        if (revoked.outcome === "ok") {
          expect(revoked.document).toMatchObject({
            status: "revoked",
            revokeReason: REASON
          });
        }

        // The travel orders and the duty order went with the ST.
        const ctx = await enter(tx, world.users.auditor, "ssk.documents.read");
        const all = await listDocumentsOfOrder(tx, ctx, order.id);

        expect(all!.map((document) => document.status)).toEqual([
          "revoked",
          "revoked"
        ]);

        const orderRow = (await tx`
          SELECT status, row_version::int AS row_version
          FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
        `) as { status: string; row_version: number }[];

        expect(orderRow[0]!.status).toBe("revoked");
        expect(orderRow[0]!.row_version).toBe(order.rowVersion + 2);

        const html = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[0]!.id
        );

        expect(html).toContain("DICABUT");

        // TST-013-3: the creator reads who ended the order, and why.
        expect(await letterEvents(tx, order.id)).toEqual([
          ISSUED_EVENT,
          {
            kind: "revoked",
            actorLabel: "Penyetuju akhir",
            summary: "ST dicabut",
            reason: REASON
          }
        ]);

        // The revoked document cannot be revoked again.
        const again = await revoke(tx, world.users.kadis, documents[0]!.id);

        expect(again.outcome).toBe("state_conflict");
      });
    });

    test("revoking one SPD touches nothing else", async () => {
      await rolledBack(async (tx) => {
        const { order, documents } = await issued(tx, { withCost: true });
        const revoked = await revoke(tx, world.users.kadis, documents[1]!.id);

        expect(revoked.outcome).toBe("ok");

        const ctx = await enter(tx, world.users.auditor, "ssk.documents.read");
        const all = await listDocumentsOfOrder(tx, ctx, order.id);

        expect(all!.map((document) => document.status)).toEqual([
          "issued",
          "revoked"
        ]);

        const orderRow = (await tx`
          SELECT status FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
        `) as { status: string }[];

        expect(orderRow[0]!.status).toBe("issued");
        // The status of the order did not change, so its timeline says nothing new.
        expect(await letterEvents(tx, order.id)).toEqual([ISSUED_EVENT]);
      });
    });

    test("TST-028-2: an operator without the final office cannot revoke, in the application or in the database", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);
        const refused = await revoke(
          tx,
          world.users.operatorDinas,
          documents[0]!.id
        );

        expect(["not_office_holder", "not_found"]).toContain(refused.outcome);

        // The same revocation written straight to the table, by an official who is
        // in scope of the order but does not hold the final office, is refused.
        await enter(tx, world.users.headBidang, "ssk.documents.revoke");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents
            SET status = 'revoked', revoke_reason = ${REASON},
                revoked_by = ${world.users.headBidang}::uuid, revoked_at = now()
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /NOT_OFFICE_HOLDER/
        );
      });
    });

    test("the head of a unit who is not the final approver cannot revoke either", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);
        const refused = await revoke(
          tx,
          world.users.headBidang,
          documents[0]!.id
        );

        expect(refused.outcome).toBe("not_office_holder");
      });
    });

    test("a revocation needs a reason of ten characters, written by the person who signs it", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);

        await enter(tx, world.users.kadis, "ssk.documents.revoke");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents
            SET status = 'revoked', revoke_reason = 'salah',
                revoked_by = ${world.users.kadis}::uuid, revoked_at = now()
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /REASON_REQUIRED/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents
            SET status = 'revoked', revoke_reason = ${REASON},
                revoked_by = ${world.users.sekretaris}::uuid, revoked_at = now()
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /NOT_OFFICE_HOLDER/
        );
      });
    });

    test("revocation is append-only: a revoked document never changes again, and nothing leads back to issued", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);
        const revoked = await revoke(tx, world.users.kadis, documents[0]!.id);

        expect(revoked.outcome).toBe("ok");

        await enter(tx, world.users.kadis, "ssk.documents.revoke");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents SET status = 'issued'
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /STATE_CONFLICT/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_documents SET revoke_reason = 'alasan yang lain sekali'
            WHERE id = ${documents[0]!.id}::uuid
          `,
          /STATE_CONFLICT/
        );
      });
    });

    test("a document is never deleted", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);

        await enter(tx, world.users.kadis, "ssk.documents.revoke");
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`DELETE FROM awcms_ssk_documents WHERE id = ${documents[0]!.id}::uuid`,
          /permission denied|cannot|never/i
        );
      });
    });
  });

  // --- TST-049, TST-050 -----------------------------------------------------------------------

  describe("the print form (REQ-049, REQ-050)", () => {
    test("TST-049-1: the letterhead of a puskesmas ST names the government, the health office and the puskesmas, the last one in bold", async () => {
      await adminRolledBack(async (tx) => {
        // A government above the health office: the first line of the letterhead.
        const government = (await tx`
          INSERT INTO awcms_offices (tenant_id, office_code, office_name)
          VALUES (${TENANT}, 'pemkab', 'Pemerintah Kabupaten Contoh')
          RETURNING id
        `) as { id: string }[];

        await tx`
          UPDATE awcms_offices SET parent_office_id = ${government[0]!.id}::uuid
          WHERE tenant_id = ${TENANT} AND office_code = 'd0'
        `;
        // The letter office of the puskesmas: a user of the puskesmas with the
        // operator role (the world has one operator, at the dinas).
        await tx`
          INSERT INTO awcms_access_policies (tenant_id, tenant_user_id, role_id, scope_id)
          SELECT ${TENANT}, ${world.users.otherPkm}::uuid, r.id, ${TENANT}
          FROM awcms_roles r
          WHERE r.tenant_id = ${TENANT} AND r.role_code = 'ssk_operator_surat'
        `;

        const order = await readyOrder(
          tx,
          world.users.creatorPkm,
          world.units.pkm,
          [world.employments.execPkm],
          false
        );
        const submitted = await submit(
          tx,
          world.users.creatorPkm,
          order.id,
          order.rowVersion
        );

        expect(submitted.outcome).toBe("ok");
        await approveAllAs(tx, order.id, [
          world.users.kepalaTu,
          world.users.kapus
        ]);

        const rows = (await tx`
          SELECT row_version::int AS row_version FROM awcms_ssk_duty_orders
          WHERE id = ${order.id}::uuid
        `) as { row_version: number }[];
        const result = await issue(
          tx,
          { id: order.id, rowVersion: rows[0]!.row_version },
          world.users.otherPkm
        );

        expect(result.outcome).toBe("ok");

        if (result.outcome !== "ok") {
          return;
        }

        const html = await printHtml(
          tx,
          world.users.otherPkm,
          result.documents[0]!.id
        );

        expect(html).toContain("<p>Pemerintah Kabupaten Contoh</p>");
        expect(html).toContain("<p>Kantor d0</p>");
        expect(html).toContain("<p><strong>Kantor pkm</strong></p>");
        expect(html.indexOf("Pemerintah Kabupaten Contoh")).toBeLessThan(
          html.indexOf("Kantor d0")
        );
        expect(html.indexOf("Kantor d0")).toBeLessThan(
          html.indexOf("<strong>Kantor pkm</strong>")
        );
        // The head of the puskesmas signs.
        expect(html).toContain("Kepala Kantor pkm");
      });
    });

    test("TST-050-1: the ST names the head of the institution and the SPD names the registered signer", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx, { withCost: true });
        const st = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[0]!.id
        );
        const spd = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[1]!.id
        );

        // The ST is signed by the final approver, titled as the head of the dinas.
        expect(st).toContain("Pejabat Contoh 04");
        expect(st).toContain("Kepala Kantor d0");
        // The SPD is signed by the registered commitment officer.
        expect(spd).toContain("Pejabat Contoh 09");
        expect(spd).toContain("Pejabat Pembuat Komitmen");
        expect(spd).not.toContain("Pejabat Contoh 04");
      });
    });

    test("TST-050-2: with no registered signer of the travel orders nothing is issued and no number is spent", async () => {
      await adminRolledBack(async (tx) => {
        const order = await approvedOrder(tx, { withCost: true });

        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Masa jabatan berakhir.'
          WHERE role_key = 'commitment_officer'
        `;

        const before = await numberCount(tx);
        const result = await issue(tx, order);

        expect(result.outcome).toBe("no_spd_issuer");
        expect(await numberCount(tx)).toBe(before);

        const orderRow = (await tx`
          SELECT status FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
        `) as { status: string }[];

        expect(orderRow[0]!.status).toBe("approved");
      });
    });

    test("TST-049-5: the body of an ST is Dasar, Kepada and Untuk, with the rank of a recorded position and dots for an unrecorded one", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx, {
          executors: bidangExecutors.slice(0, 2)
        });
        const html = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[0]!.id
        );

        expectInOrder(html, [
          "<h1>SURAT TUGAS</h1>",
          `NOMOR ${documents[0]!.number}`,
          "<h2>Dasar</h2><p>Surat Contoh nomor CONTOH/001.</p>",
          "MEMERINTAHKAN:",
          "<h2>Kepada</h2>",
          "Pelaksana Contoh 01",
          "<dt>Pangkat/gol</dt><dd>Penata (III/c)</dd>",
          "<dt>NIP</dt><dd>990000000000000101</dd>",
          "Pelaksana Contoh 11",
          `<dt>Pangkat/gol</dt><dd>${BLANK}</dd>`,
          "<dt>NIP</dt><dd>990000000000000111</dd>",
          "<h2>Untuk</h2>",
          "Supervisi program Contoh. Melakukan supervisi dan pendampingan.",
          "Tempat: Puskesmas Contoh 1.",
          "Waktu: 12 sampai 14 Februari 2027 (3 hari).",
          "Paraf hierarki",
          "Kepala Kantor d0,",
          "Pejabat Contoh 04",
          "Pembina Tk. I (IV/b)",
          "NIP 99700010"
        ]);
        expect(html).toContain(
          '<link rel="stylesheet" href="/css/ssk-print.css">'
        );
        expect(html).not.toContain("<style");
        expect(html).not.toContain("<script");
      });
    });

    test("TST-049-5: an order without a written basis names the agenda it was made from, on the days of its own time zone", async () => {
      await adminRolledBack(async (tx) => {
        // 12 February 00:30 to 14 February 23:30 in WIB; in UTC the first is the 11th.
        const agenda = (await tx`
          INSERT INTO awcms_ssk_agendas
            (tenant_id, unit_id, title, starts_at, ends_at, location_text, created_by)
          VALUES (${TENANT}, ${world.units.bidang}::uuid, 'Pembinaan Contoh',
                  '2027-02-11T17:30:00Z', '2027-02-14T16:30:00Z', 'Lokasi Contoh',
                  ${world.users.creatorBidang}::uuid)
          RETURNING id
        `) as { id: string }[];

        await tx`UPDATE awcms_ssk_agendas SET status = 'proposed', row_version = 2 WHERE id = ${agenda[0]!.id}::uuid`;
        await tx`UPDATE awcms_ssk_agendas SET status = 'confirmed', row_version = 3 WHERE id = ${agenda[0]!.id}::uuid`;

        const draft = await makeDraft(
          tx,
          world.users.creatorBidang,
          world.units.bidang,
          "Supervisi program Contoh",
          agenda[0]!.id
        );
        const order = await fill(
          tx,
          world.users.creatorBidang,
          draft.id,
          draft.rowVersion,
          [world.employments.execBidang],
          { basisText: null }
        );
        const result = await issue(tx, await approve(tx, order));

        if (result.outcome !== "ok") {
          throw new Error(`issue refused: ${JSON.stringify(result)}`);
        }

        expect(
          await printHtml(
            tx,
            world.users.operatorDinas,
            result.documents[0]!.id
          )
        ).toContain(
          "<h2>Dasar</h2><p>Agenda Pembinaan Contoh, 12 sampai 14 Februari 2027</p>"
        );
      });
    });

    test("TST-049-3, TST-049-5: the letters say what was approved, not what the order holds now", async () => {
      await adminRolledBack(async (tx) => {
        const order = await approvedOrder(tx, { withCost: true });
        const later = "Diubah sesudah disetujui";

        // The guards refuse these writes. Only a superuser who switches them off can
        // show which of the two copies the letters are written from.
        await tx.unsafe("SET LOCAL session_replication_role = replica");
        await tx`
          UPDATE awcms_ssk_duty_orders
          SET title = ${later}, task_text = ${later}, basis_text = ${later},
              depart_from = ${later}, transport_mode = ${later}
          WHERE id = ${order.id}::uuid
        `;
        await tx`
          UPDATE awcms_ssk_duty_order_destinations SET place_text = ${later}
          WHERE duty_order_id = ${order.id}::uuid
        `;
        await tx`
          UPDATE awcms_ssk_duty_order_cost_lines
          SET funding_source = ${later}, account_code = ${later}
          WHERE duty_order_id = ${order.id}::uuid
        `;
        await tx`
          UPDATE awcms_ssk_staff_positions SET rank_grade = ${later}
          WHERE employment_id = ${world.employments.execBidang}::uuid
        `;
        await tx.unsafe("SET LOCAL session_replication_role = origin");

        const result = await issue(tx, order);

        if (result.outcome !== "ok") {
          throw new Error(`issue refused: ${JSON.stringify(result)}`);
        }

        expect(result.documents).toHaveLength(2);

        for (const document of result.documents) {
          const html = await printHtml(
            tx,
            world.users.operatorDinas,
            document.id
          );

          expect(html).not.toContain(later);
          expect(html).toContain("Supervisi program Contoh");
          expect(html).toContain("Penata (III/c)");
        }
      });
    });

    test("TST-049-3, TST-034-4: the ten rows of an SPD, with the account and no amount", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx, {
          withCost: true,
          executors: bidangExecutors.slice(0, 2),
          costsOf: ([first]) => ({
            lines: [
              {
                component: "daily_allowance",
                fundingSource: "Sumber Contoh",
                accountCode: SHARED_ACCOUNT,
                quantity: "3.00",
                unitLabel: "hari",
                unitPrice: "100000.00"
              },
              {
                memberId: first!.id,
                component: "transport",
                fundingSource: "Sumber Contoh",
                accountCode: OWN_ACCOUNT,
                quantity: "1.00",
                unitLabel: "kali",
                unitPrice: "250000.00"
              }
            ]
          })
        });
        const own = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[1]!.id
        );
        const other = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[2]!.id
        );

        expect(
          [...own.matchAll(/<td class="no"[^>]*>(\d+)<\/td>/g)].map(
            (match) => match[1]
          )
        ).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
        expectInOrder(own, [
          `<dt>Nomor</dt><dd>${documents[1]!.number}</dd>`,
          "SURAT PERJALANAN DINAS (SPD)",
          "Pejabat Pembuat Komitmen",
          "Pejabat Contoh 09",
          "Pelaksana Contoh 01\nNIP 990000000000000101",
          "a. Penata (III/c)",
          "b. Pengelola Program Contoh, Kantor d0",
          "c. C",
          "Supervisi program Contoh",
          "Alat angkut yang dipergunakan",
          "Mobil dinas",
          "a. Kantor Contoh",
          "b. Puskesmas Contoh 1",
          "a. 3 hari",
          "b. 12 Februari 2027",
          "c. 14 Februari 2027",
          "Pembebanan anggaran",
          "a. Kantor d0",
          `b. ${SHARED_ACCOUNT}, ${OWN_ACCOUNT}`,
          `Surat Tugas Nomor ${documents[0]!.number}`
        ]);

        // An executor without a recorded position, charged to the shared account only.
        expectInOrder(other, [
          "Pelaksana Contoh 11\nNIP 990000000000000111",
          `a. ${BLANK}`,
          "b. Pengelola Program Contoh, Kantor d0",
          `c. ${BLANK}`,
          `b. ${SHARED_ACCOUNT}</td>`
        ]);
        expect(other).not.toContain(OWN_ACCOUNT);

        // The letter office reads this print and may not read a cost (REQ-034).
        for (const html of [own, other]) {
          expect(html).not.toMatch(/100[.,]?000|250[.,]?000|300[.,]?000/);
          expect(html).not.toMatch(/550[.,]?000|\bRp\b/);
        }
      });
    });

    test("TST-049-2, TST-049-4: the back of an SPD has parts I to VIII, the arrival left and the departure right", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx, { withCost: true });
        const html = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[1]!.id
        );

        expectInOrder(html, [
          'class="legs"',
          "<strong>I.</strong>",
          "Berangkat dari (tempat kedudukan)</dt><dd>Kantor Contoh",
          "<dt>Ke</dt><dd>Puskesmas Contoh 1",
          "<strong>II.</strong>",
          "Tiba di</dt><dd>Puskesmas Contoh 1",
          "Berangkat dari</dt><dd>Puskesmas Contoh 1",
          "<dt>Ke</dt><dd>Kantor Contoh",
          "<strong>III.</strong>",
          "Tiba di</dt><dd>Kantor Contoh",
          "<strong>IV.</strong>",
          "<strong>V.</strong>",
          "<strong>VI.</strong>",
          "VII. Catatan lain-lain",
          "VIII. PERHATIAN: PPK yang menerbitkan SPD",
          "Pejabat Pembuat Komitmen,",
          "Pejabat Contoh 09"
        ]);
        expect(html).toContain(
          '<link rel="stylesheet" href="/css/ssk-print.css">'
        );
        expect(html).not.toContain("<style");
        expect(html).not.toContain("<script");
      });
    });
  });

  // --- REQ-078: the recorded position on the letters -------------------------------------------

  describe("the recorded position on the letters (REQ-078)", () => {
    test("TST-078-1: what an administrator records is on the ST and the SPD of the next order", async () => {
      await rolledBack(async (tx) => {
        // Nothing is recorded for this executor: the letters would print dots.
        const executor = bidangExecutors[1]!;
        const recorded = await recordPosition(tx, adminDinas, executor, {
          rankGrade: "Penata Muda (III/a)",
          positionTitle: "Analis Contoh",
          travelClass: "B"
        });

        expect(recorded.outcome).toBe("ok");

        const { documents } = await issued(tx, {
          withCost: true,
          executors: [executor]
        });
        const st = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[0]!.id
        );
        const spd = await printHtml(
          tx,
          world.users.operatorDinas,
          documents[1]!.id
        );

        expectInOrder(st, [
          "Pelaksana Contoh 11",
          "<dt>Pangkat/gol</dt><dd>Penata Muda (III/a)</dd>",
          "Analis Contoh"
        ]);
        expectInOrder(spd, [
          "Pelaksana Contoh 11\nNIP 990000000000000111",
          "a. Penata Muda (III/a)",
          "b. Analis Contoh, Kantor d0",
          "c. B"
        ]);
      });
    });

    test("TST-078-2: a later position leaves the issued letter as it was, and the next letter prints it", async () => {
      await rolledBack(async (tx) => {
        const executor = world.employments.execBidang;
        const { documents } = await issued(tx);
        const print = (id: string) =>
          printHtml(tx, world.users.operatorDinas, id);
        const before = await print(documents[0]!.id);

        expect(before).toContain("Penata (III/c)");

        const promoted = await recordPosition(tx, adminDinas, executor, {
          rankGrade: "Penata Tk. I (III/d)",
          positionTitle: "Ketua Tim Contoh"
        });

        expect(promoted.outcome).toBe("ok");
        expect(await print(documents[0]!.id)).toBe(before);

        const next = await issued(tx, {
          title: "Perjalanan Contoh Berikutnya"
        });

        expectInOrder(await print(next.documents[0]!.id), [
          "Pelaksana Contoh 01",
          "<dd>Penata Tk. I (III/d)</dd>",
          "Ketua Tim Contoh"
        ]);
      });
    });

    test("TST-078-6: after a transfer the former rank, position and class are not printed", async () => {
      await rolledBack(async (tx) => {
        const executor = world.employments.execBidang;
        const draft = await readyOrder(
          tx,
          world.users.creatorBidang,
          world.units.bidang,
          [executor],
          true
        );

        await transfer(tx, executor, "bidang2", await dayAt(tx, 0));

        const order = await approve(tx, draft, true);
        const result = await issue(tx, order);

        if (result.outcome !== "ok") {
          throw new Error(`issue refused: ${JSON.stringify(result)}`);
        }

        const [st, spd] = [
          await printHtml(
            tx,
            world.users.operatorDinas,
            result.documents[0]!.id
          ),
          await printHtml(
            tx,
            world.users.operatorDinas,
            result.documents[1]!.id
          )
        ];

        expect(st).not.toContain("Penata (III/c)");
        expectInOrder(st, [
          "Pelaksana Contoh 01",
          `<dt>Pangkat/gol</dt><dd>${BLANK}</dd>`
        ]);
        expectInOrder(spd, [
          "Pelaksana Contoh 01\nNIP 990000000000000101",
          `a. ${BLANK}`,
          `c. ${BLANK}`
        ]);
      });
    });

    test("TST-078-7: an acting head sent by the dinas signs a letter of the puskesmas with their rank, and the letter office reads that one position of the dinas and no other", async () => {
      await rolledBack(async (tx) => {
        // Three officials of the dinas act for the puskesmas; only one of them signs
        // a letter that prints a rank.
        const signer = world.users.pltKadis;
        const approver = world.users.sekretaris;
        const travelSigner = world.users.plhBidang;
        const positionOf = async (
          userId: string,
          positionTitle: string,
          day: number
        ) => {
          const { id } = await employmentOf(tx, userId);

          expect(
            (
              await recordPosition(tx, adminDinas, id, {
                rankGrade: "Pembina (IV/a)",
                positionTitle,
                effectiveFrom: await dayAt(tx, day)
              })
            ).outcome
          ).toBe("ok");
        };

        await positionOf(signer, "Jabatan Lama Penanda Tangan", -60);
        await positionOf(signer, "Jabatan Penanda Tangan", -30);
        await positionOf(signer, "Rencana Jabatan Penanda Tangan", 30);
        await positionOf(approver, "Jabatan Pemeriksa", -30);
        await positionOf(travelSigner, "Jabatan Penanda Tangan SPD", -30);

        await actForPkm(tx, [
          ["final_approver", signer],
          ["admin_head", approver],
          ["commitment_officer", travelSigner]
        ]);

        expectInOrder(await letterOfPkm(tx, approver, signer), [
          "Plt. Kepala Kantor pkm",
          "Pejabat Contoh 10",
          "Pembina (IV/a)"
        ]);

        // The head of the dinas and an executor of the bidang have a position too.
        await enter(tx, operatorPkm, "ssk.documents.publish");
        const readable = (await tx`
          SELECT position_title FROM awcms_ssk_staff_positions
        `) as { position_title: string }[];

        expect(readable.map((row) => row.position_title)).toEqual([
          "Jabatan Penanda Tangan"
        ]);
      });
    });

    test("a signer whose last day is still to come keeps their rank and number, also in the letters of another institution", async () => {
      await rolledBack(async (tx) => {
        const signer = world.users.pltKadis;
        const { id, profileId } = await employmentOf(tx, signer);

        await recordPosition(tx, adminDinas, id, {
          rankGrade: "Pembina (IV/a)"
        });
        await actForPkm(tx, [["final_approver", signer]]);
        await endEmployment(tx, id, await dayAt(tx, 1));
        // Already employed elsewhere as well, at an office that is no SSK unit.
        await hire(tx, {
          profileId,
          employeeNo: "99700063",
          officeCode: "luar",
          day: await dayAt(tx, 0),
          userId: signer
        });

        expectInOrder(await letterOfPkm(tx, world.users.kepalaTu, signer), [
          "Plt. Kepala Kantor pkm",
          "Pejabat Contoh 10",
          "Pembina (IV/a)",
          "99700018"
        ]);
      });
    });
  });

  describe("the logos of the letterhead (REQ-080, ALG-009 item 13)", () => {
    const REGION = pngImage(60, 72);
    const OTHER_REGION = pngImage(60, 72, [10, 120, 60]);
    const OWN = pngImage(72, 60, [160, 30, 30]);
    const OTHER_OWN = pngImage(72, 60, [90, 40, 140]);

    /** An administrator puts a logo on the letterhead; `null` is the place of the region. */
    const putLogo = async (
      tx: Bun.TransactionSQL,
      by: string,
      unitId: string | null,
      content: Uint8Array
    ): Promise<string> => {
      const result = await uploadLogo(
        tx,
        await enter(tx, by, "ssk.units.manage"),
        unitId,
        { mediaType: "image/png", width: 60, height: 60, content }
      );

      if (result.outcome !== "ok") {
        throw new Error(`the logo was refused: ${result.outcome}`);
      }

      return result.place.logo!.id;
    };

    /** Side, text and picture of every logo that a printed letter draws. */
    const logosOn = (html: string) =>
      [
        ...html.matchAll(
          /<img class="(\w+)" alt="([^"]*)" src="data:image\/png;base64,([^"]*)">/g
        )
      ].map(([, side, alt, data]) => [side, alt, data]);
    const drawn = (side: string, alt: string, content: Uint8Array) => [
      side,
      alt,
      Buffer.from(content).toString("base64")
    ];

    /** The letters of the puskesmas come from the puskesmas itself and from its pustu. */
    const letterOfPustu = (tx: Bun.TransactionSQL) =>
      issuedByPkm(
        tx,
        [world.users.pjPustu, world.users.kepalaTu, world.users.kapus],
        world.users.creatorPustu,
        world.units.pustu,
        world.employments.execPustu
      );

    test("TST-080-1, TST-080-2, TST-080-8: a puskesmas prints the logo of the region and its own, the dinas that of the region alone", async () => {
      await rolledBack(async (tx) => {
        await putLogo(tx, adminDinas, null, REGION);
        await putLogo(tx, adminPkm, world.units.pkm, OWN);
        await putLogo(tx, adminRs, world.units.rs, OTHER_OWN);

        const both = [
          drawn("left", "Logo daerah", REGION),
          drawn("right", "Logo Kantor pkm", OWN)
        ];

        expect(
          logosOn(
            await letterOfPkm(tx, world.users.kepalaTu, world.users.kapus)
          )
        ).toEqual(both);
        expect(
          logosOn(await printHtml(tx, operatorPkm, await letterOfPustu(tx)))
        ).toEqual(both);

        // The ST and the SPD of an order of the dinas.
        const { documents } = await issued(tx, { withCost: true });

        expect(documents).toHaveLength(2);

        for (const { id } of documents) {
          expect(
            logosOn(await printHtml(tx, world.users.operatorDinas, id))
          ).toEqual([drawn("left", "Logo daerah", REGION)]);
        }
      });
    });

    test("TST-080-6: an issued letter keeps its logos when one is replaced and the other taken off; the next letter has what is in force", async () => {
      await rolledBack(async (tx) => {
        const region = await putLogo(tx, adminDinas, null, REGION);
        const own = await putLogo(tx, adminPkm, world.units.pkm, OWN);
        const letter = await letterOfPustu(tx);
        const before = await printHtml(tx, operatorPkm, letter);
        const [row] = (await tx`
          SELECT content_snapshot #> '{blocks,0,logos}' AS logos
          FROM awcms_ssk_documents WHERE id = ${letter}::uuid
        `) as { logos: unknown }[];
        const sha256 = (content: Uint8Array) =>
          new Bun.CryptoHasher("sha256").update(content).digest("hex");

        expect(row!.logos).toEqual([
          {
            side: "left",
            id: region,
            sha256: sha256(REGION),
            alt: "Logo daerah"
          },
          {
            side: "right",
            id: own,
            sha256: sha256(OWN),
            alt: "Logo Kantor pkm"
          }
        ]);
        expect(logosOn(before)).toHaveLength(2);

        await putLogo(tx, adminDinas, null, OTHER_REGION);
        expect(
          (
            await retireLogo(
              tx,
              await enter(tx, adminPkm, "ssk.units.manage"),
              own
            )
          ).outcome
        ).toBe("ok");
        expect(await printHtml(tx, operatorPkm, letter)).toBe(before);
        expect(
          logosOn(await printHtml(tx, operatorPkm, await letterOfPustu(tx)))
        ).toEqual([drawn("left", "Logo daerah", OTHER_REGION)]);

        await putLogo(tx, adminPkm, world.units.pkm, OTHER_OWN);
        expect(await printHtml(tx, operatorPkm, letter)).toBe(before);
      });
    });

    test("TST-080-7: a letter issued before the first logo stays without one", async () => {
      await rolledBack(async (tx) => {
        const letter = await letterOfPustu(tx);
        const before = await printHtml(tx, operatorPkm, letter);

        await putLogo(tx, adminDinas, null, REGION);
        await putLogo(tx, adminPkm, world.units.pkm, OWN);

        expect(before).not.toContain("<img");
        expect(await printHtml(tx, operatorPkm, letter)).toBe(before);
      });
    });
  });

  // --- RLS across units ------------------------------------------------------------------------

  describe("scope across units (THR-001)", () => {
    test("an official of another unit reads neither the documents nor the numbers of the order", async () => {
      await rolledBack(async (tx) => {
        const { order, documents } = await issued(tx);
        const stranger = await enter(
          tx,
          world.users.headBidang2,
          "ssk.documents.read"
        );

        expect(
          await getDocumentView(tx, stranger, documents[0]!.id)
        ).toBeNull();
        expect(await listDocumentsOfOrder(tx, stranger, order.id)).toBeNull();

        const page = await listNumberLedger(
          tx,
          stranger,
          { search: null, year: null, documentType: null, limit: 50 },
          null
        );

        expect(
          page.items.some((item) => item.documentId === documents[0]!.id)
        ).toBe(false);

        // The creator of the order reads its documents (scope: own).
        const creator = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.documents.read"
        );

        expect(
          await getDocumentView(tx, creator, documents[0]!.id)
        ).not.toBeNull();
      });
    });

    test("the worker role has no access to the number tables", async () => {
      const rows = (await getAdminSql()`
        SELECT has_table_privilege('awcms_worker', 'awcms_ssk_number_sequences', 'SELECT') AS seq,
               has_table_privilege('awcms_worker', 'awcms_ssk_document_numbers', 'SELECT') AS num,
               has_table_privilege('awcms_app', 'awcms_ssk_number_sequences', 'DELETE') AS seq_del,
               has_table_privilege('awcms_app', 'awcms_ssk_document_numbers', 'DELETE') AS num_del
      `) as {
        seq: boolean;
        num: boolean;
        seq_del: boolean;
        num_del: boolean;
      }[];

      expect(rows[0]).toEqual({
        seq: false,
        num: false,
        seq_del: false,
        num_del: false
      });
    });
  });

  // --- the guards of sql/9021, attacked ------------------------------------------------------

  describe("the number book guards (sql/9021)", () => {
    const sequenceOf = async (tx: Bun.TransactionSQL, by: string) => {
      const numberId = await seedDocumentNumber(tx, {
        tenantId: TENANT,
        unitId: world.units.bidang,
        createdBy: by,
        year: 2031
      });
      const rows = (await tx`
        SELECT s.id AS sequence_id, n.id AS number_id, s.last_value::int AS last_value
        FROM awcms_ssk_document_numbers n
        JOIN awcms_ssk_number_sequences s ON s.id = n.sequence_id
        WHERE n.id = ${numberId}::uuid
      `) as { sequence_id: string; number_id: string; last_value: number }[];

      return rows[0]!;
    };

    test("a number that skips the counter is refused (gap)", async () => {
      await rolledBack(async (tx) => {
        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");

        const series = await sequenceOf(tx, world.users.operatorDinas);

        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_document_numbers
              (tenant_id, sequence_id, unit_id, value, formatted, created_by)
            VALUES (${TENANT}, ${series.sequence_id}::uuid, ${world.units.bidang}::uuid,
                    ${series.last_value + 1}, 'CONTOH/GAP/1', ${world.users.operatorDinas}::uuid)
          `,
          /NUMBER_GAP/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_number_sequences SET last_value = last_value + 2
            WHERE id = ${series.sequence_id}::uuid
          `,
          /NUMBER_GAP/
        );
      });
    });

    test("the counter never goes down and a counter that moved without a number is refused at commit", async () => {
      await rolledBack(async (tx) => {
        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");

        const series = await sequenceOf(tx, world.users.operatorDinas);

        await seedDocumentNumber(tx, {
          tenantId: TENANT,
          unitId: world.units.bidang,
          createdBy: world.users.operatorDinas,
          year: 2031
        });
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_number_sequences SET last_value = last_value - 1
            WHERE id = ${series.sequence_id}::uuid
          `,
          /NUMBER_GAP/
        );

        // A counter raised by one with no number behind it passes the row guard and
        // is caught when the transaction closes.
        await tx`
          UPDATE awcms_ssk_number_sequences SET last_value = last_value + 1
          WHERE id = ${series.sequence_id}::uuid
        `;
        await refusedInSavepoint(
          tx,
          async (sp) => {
            await sp`SET CONSTRAINTS ALL IMMEDIATE`;
          },
          /NUMBER_GAP/
        );
      });
    });

    test("a series that the session cannot read when the transaction closes is refused, not passed over", async () => {
      await rolledBack(async (tx) => {
        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await sequenceOf(tx, world.users.operatorDinas);

        // The number book is out of reach of an employee: the check has nothing to compare.
        await enter(tx, world.users.creatorBidang, "ssk.duty_orders.read");
        await refusedInSavepoint(
          tx,
          async (sp) => {
            await sp`SET CONSTRAINTS ALL IMMEDIATE`;
          },
          /NUMBER_GAP/
        );

        // The one who took the number closes the same series.
        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await endRequest(tx);
      });
    });

    test("a number is never deleted, changed or reused, and a series is never deleted", async () => {
      await rolledBack(async (tx) => {
        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");

        const series = await sequenceOf(tx, world.users.operatorDinas);

        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`DELETE FROM awcms_ssk_document_numbers WHERE id = ${series.number_id}::uuid`,
          /permission denied|NUMBER_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`DELETE FROM awcms_ssk_number_sequences WHERE id = ${series.sequence_id}::uuid`,
          /permission denied|NUMBER_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_document_numbers SET formatted = 'CONTOH/UBAH/1'
            WHERE id = ${series.number_id}::uuid
          `,
          /NUMBER_FROZEN/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_number_sequences SET pattern = 'CONTOH/{seq}/BARU/{year}'
            WHERE id = ${series.sequence_id}::uuid
          `,
          /NUMBER_FROZEN/
        );
        // The same written number twice in a tenant is refused by its unique key.
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            INSERT INTO awcms_ssk_number_sequences
              (tenant_id, unit_id, document_type, year, last_value, pattern, created_by)
            VALUES (${TENANT}, ${world.units.bidang}::uuid, 'st', 2031, 1,
                    'CONTOH/{seq}/{year}', ${world.users.operatorDinas}::uuid)
          `,
          /duplicate key|unique/i
        );
      });
    });

    test("a number turns void only with its revoked document and the same reason, and never goes back", async () => {
      await rolledBack(async (tx) => {
        const { documents } = await issued(tx);
        const numberId = (
          (await tx`
            SELECT number_id AS id FROM awcms_ssk_documents WHERE id = ${documents[0]!.id}::uuid
          `) as { id: string }[]
        )[0]!.id;

        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_document_numbers
            SET status = 'void', void_reason = ${REASON}, voided_at = now()
            WHERE id = ${numberId}::uuid
          `,
          /NUMBER_FROZEN/
        );

        const revoked = await revoke(tx, world.users.kadis, documents[0]!.id);

        expect(revoked.outcome).toBe("ok");

        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_document_numbers SET status = 'issued', void_reason = NULL, voided_at = NULL
            WHERE id = ${numberId}::uuid
          `,
          /NUMBER_FROZEN/
        );
      });
    });
  });

  describe("the document guards (sql/9021)", () => {
    const insertDocument = async (
      sp: Bun.SQL,
      input: {
        orderId: string;
        by: string;
        documentType?: "st" | "spd";
        memberId?: string | null;
        numberType?: "st" | "spd";
        numberId?: string;
      }
    ) => {
      const rounds = (await sp`
        SELECT r.id FROM awcms_ssk_duty_order_rounds r
        JOIN awcms_ssk_duty_orders d ON d.id = r.duty_order_id AND d.current_round = r.round_no
        WHERE d.id = ${input.orderId}::uuid
      `) as { id: string }[];
      const numberId =
        input.numberId ??
        (await seedDocumentNumber(sp, {
          tenantId: TENANT,
          unitId: world.units.bidang,
          createdBy: input.by,
          documentType: input.numberType ?? input.documentType ?? "st"
        }));
      const type = input.documentType ?? "st";

      return sp`
        INSERT INTO awcms_ssk_documents
          (tenant_id, duty_order_id, round_id, document_type, member_id, number_id,
           template_id, content_snapshot, content_sha256, dated_on, issuance_mode, created_by)
        VALUES (${TENANT}, ${input.orderId}::uuid, ${rounds[0]!.id}::uuid, ${type},
                ${input.memberId ?? null}::uuid, ${numberId}::uuid,
                ${type === "st" ? stTemplateId : spdTemplateId}::uuid,
                '{"v":1}'::jsonb, ${"1".repeat(64)}, ${DATED_ON}, 'paper', ${input.by}::uuid)
      `;
    };

    test("SOD-04 at the table: a decider cannot write the document, an operator can", async () => {
      await rolledBack(async (tx) => {
        const order = await approvedOrder(tx);

        await enter(tx, world.users.kadis, "ssk.documents.publish");
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertDocument(sp, { orderId: order.id, by: world.users.kadis }),
          /SELF_DECISION|SOD-04|row-level security/
        );

        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await insertDocument(tx, {
          orderId: order.id,
          by: world.users.operatorDinas
        });
      });
    });

    test("a document needs an approved order, a number of its own type and a template of its own type", async () => {
      await rolledBack(async (tx) => {
        const order = await approvedOrder(tx);

        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertDocument(sp, {
              orderId: order.id,
              by: world.users.operatorDinas,
              numberType: "spd"
            }),
          /NUMBER_MISMATCH/
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            sp`
            UPDATE awcms_ssk_duty_orders SET status = 'issued', row_version = row_version + 1
            WHERE id = ${order.id}::uuid
          `,
          /DOCUMENT_MISSING/
        );
      });
    });

    test("one number carries one document, and a live ST is unique per order", async () => {
      await rolledBack(async (tx) => {
        const order = await approvedOrder(tx);
        const other = await approvedOrder(tx, {
          title: "Perjalanan Contoh Lain"
        });

        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");

        const numberId = await seedDocumentNumber(tx, {
          tenantId: TENANT,
          unitId: world.units.bidang,
          createdBy: world.users.operatorDinas
        });

        await insertDocument(tx, {
          orderId: order.id,
          by: world.users.operatorDinas,
          numberId
        });
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertDocument(sp, {
              orderId: other.id,
              by: world.users.operatorDinas,
              numberId
            }),
          /duplicate key|unique/i
        );
        await refusedInSavepoint(
          tx,
          (sp) =>
            insertDocument(sp, {
              orderId: order.id,
              by: world.users.operatorDinas
            }),
          /duplicate key|unique/i
        );
      });
    });

    test("a revoked order is written with its revoked ST, by the same person", async () => {
      await rolledBack(async (tx) => {
        const { order } = await issued(tx);

        await enter(tx, world.users.kadis, "ssk.documents.revoke");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders SET status = 'revoked', row_version = row_version + 1
            WHERE id = ${order.id}::uuid
          `,
          /DOCUMENT_MISSING/
        );
      });
    });
  });
});
