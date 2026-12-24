/**
 * Requests that say which duty orders they are about (issue #308, NFR-01, REQ-033),
 * against a real PostgreSQL, as the least-privilege runtime role with FORCE RLS in force.
 *
 * After some years an official has held or decided a step of thousands of orders, and every
 * policy of a request goes through all of them. A request about one order therefore opens
 * its context for that order, a decision for the order of its step, and the queue for the
 * orders with an open step. That may only leave orders out:
 *
 *   - An order that is not the reader's stays closed when the request names it.
 *   - The answer is the one the same request got when it went through every order, for each
 *     role and each state of an order.
 *
 * A list still goes through every order, up to `MAX_PROBE_IDS`. Those the official travels on
 * come first there, then what waits for them and then the newest, so that only the oldest are
 * ever left out. An office that the official holds today opens every step it was ever asked to
 * decide; one that they have left, only what they decided in it.
 *
 * What it saves is measured by `ssk-read-volume-db.integration.test.ts` (rows read) and
 * `bun run ssk:load` (time). Synthetic data only. Gated on `DATABASE_URL` (harness section
 * Gating).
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
  integrationEnabled,
  resetDatabase,
  setupIntegrationDatabase,
  teardownIntegrationDatabase
} from "./harness";
import {
  approveAllAs,
  decideAs,
  employmentOf,
  endRequest,
  makeDraft,
  readyOrder,
  Rollback,
  rolledBack,
  seedApprovalWorld,
  seedOfficeHolder,
  seedPerson,
  submit,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { seedPublishedTemplate } from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import {
  decideApprovalStep,
  listApprovalTasks
} from "../../src/modules/ssk/application/approval-tasks";
import { listDocumentsOfOrder } from "../../src/modules/ssk/application/document-directory";
import {
  issueDocuments,
  revokeDocument
} from "../../src/modules/ssk/application/document-issue";
import { previewApprovalSteps } from "../../src/modules/ssk/application/duty-order-approval";
import {
  getDutyOrder,
  getDutyOrderTimeline,
  type DutyOrderStatus
} from "../../src/modules/ssk/application/duty-order-directory";
import {
  cancelDutyOrder,
  readCosts
} from "../../src/modules/ssk/application/duty-order-draft";
import { readMembersWithoutPosition } from "../../src/modules/ssk/application/duty-order-parts";
import {
  enterSskActorContext,
  MAX_PROBE_IDS,
  withinOrders,
  type SskActorContext,
  type SskRequestFocus
} from "../../src/modules/ssk/application/ssk-actor-context";
import { openDutyOrderReadContext } from "../../src/modules/ssk/application/ssk-route-support";

const suite = integrationEnabled ? describe : describe.skip;

const READ = "ssk.duty_orders.read";
const DECIDE = "ssk.duty_decisions.approve";
const REASON = "Alasan contoh yang cukup panjang.";

let world: ApprovalWorld;
let adminDinas: string;

/** A superuser transaction that leaves nothing behind: no policy narrows what a query finds. */
async function adminRolledBack(
  fn: (tx: Bun.TransactionSQL) => Promise<void>
): Promise<void> {
  try {
    await getAdminSql().begin(async (tx) => {
      await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
      await fn(tx);
      throw new Rollback("rollback");
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  }
}

/** Makes somebody stand in for an official, the head of the unit by default. Returns the row of the register. */
async function standIn(
  tx: Bun.SQL,
  unitId: string,
  userId: string,
  {
    roleKey = "unit_head",
    from = "2026-03-01T00:00:00Z",
    to = "2097-01-01T00:00:00Z"
  }: { roleKey?: string; from?: string; to?: string } = {}
): Promise<string> {
  const rows = (await tx`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES (${TENANT}, ${unitId}::uuid, ${roleKey}, ${userId}::uuid, 'acting_absent',
            'SK Contoh 02', ${from}, ${to}, ${world.users.auditor}::uuid)
    RETURNING id
  `) as { id: string }[];

  return rows[0]!.id;
}

/** Opens the context of a request of `userId`: about some of the orders, or about all of them. */
function open(
  tx: Bun.SQL,
  userId: string,
  permissionKey: string,
  about?: SskRequestFocus
): Promise<SskActorContext> {
  return enterSskActorContext(tx, {
    tenantId: TENANT,
    tenantUserId: userId,
    permissionKey,
    about
  });
}

/** The orders that the request goes through because of its reader. */
function ordersOf(ctx: SskActorContext): string[] {
  return ctx.settings.scopeDutyOrders.split(",").filter(Boolean).sort();
}

/** The orders of an official's request: by the query alone, and with the policies on top of it. */
async function ordersOfOfficial(
  tx: Bun.SQL,
  userId: string
): Promise<string[]> {
  const byQuery = ordersOf(await open(tx, userId, READ));

  await tx`SET LOCAL ROLE awcms_app`;
  expect(ordersOf(await open(tx, userId, READ))).toEqual(byQuery);
  await tx`RESET ROLE`;

  return byQuery;
}

/** The orders that the policies open to the request. */
async function openOrders(tx: Bun.SQL): Promise<string[]> {
  const rows = (await tx`
    SELECT id FROM awcms_ssk_duty_orders ORDER BY id
  `) as { id: string }[];

  return rows.map((row) => row.id);
}

/** An order that waits for the head of its unit: the bidang, unless said otherwise. */
async function waitingOrder(
  tx: Bun.TransactionSQL,
  {
    by = world.users.creatorBidang,
    unit = world.units.bidang,
    executor = world.employments.execBidang,
    withCost = false
  }: {
    by?: string;
    unit?: string;
    executor?: string;
    withCost?: boolean;
  } = {}
): Promise<string> {
  const order = await readyOrder(tx, by, unit, [executor], withCost);
  const submitted = await submit(tx, by, order.id, order.rowVersion);

  if (submitted.outcome !== "ok") {
    throw new Error(`submit refused: ${JSON.stringify(submitted)}`);
  }

  await endRequest(tx);

  return order.id;
}

/** An order of the other bidang, which waits for the head of that one. */
function orderElsewhere(tx: Bun.TransactionSQL): Promise<string> {
  return waitingOrder(tx, {
    by: world.users.creatorBidang2,
    unit: world.units.bidang2
  });
}

/** The step of the order that waits for a decision, as the auditor reads it. */
async function openStepOf(
  tx: Bun.SQL,
  orderId: string
): Promise<{ id: string; contentSha256: string }> {
  await open(tx, world.users.auditor, READ);

  const rows = (await tx`
    SELECT s.id, r.content_sha256
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_order_rounds r ON r.id = s.round_id
    WHERE s.duty_order_id = ${orderId}::uuid AND s.state = 'open'
  `) as { id: string; content_sha256: string }[];

  return { id: rows[0]!.id, contentSha256: rows[0]!.content_sha256 };
}

async function approveAs(
  tx: Bun.TransactionSQL,
  userId: string,
  step: { id: string; contentSha256: string }
): Promise<{ outcome: string; ctx: SskActorContext }> {
  const ctx = await open(tx, userId, DECIDE, { approvalStepId: step.id });
  const { outcome } = await decideApprovalStep(tx, ctx, step.id, {
    decision: "approve",
    reason: null,
    contentSha256: step.contentSha256
  });

  return { outcome, ctx };
}

suite("ssk requests about some of the orders (issue #308)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();

    for (const documentType of ["st", "spd"]) {
      await seedPublishedTemplate(getAdminSql(), {
        tenantId: TENANT,
        drafter: world.users.auditor,
        publisher: world.users.kadis,
        documentType,
        effectiveFrom: "2026-01-01"
      });
    }

    await seedOfficeHolder(
      world.units.d0,
      world.users.plhBidang,
      world.users.auditor,
      "commitment_officer"
    );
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

  test("a request about one order goes through that order alone, and one about none in particular through all of the official's", async () => {
    await rolledBack(async (tx) => {
      const first = await waitingOrder(tx);
      const second = await waitingOrder(tx);
      const head = world.users.headBidang;

      expect(
        ordersOf(await openDutyOrderReadContext(tx, TENANT, head, null))
      ).toEqual([first, second].sort());

      const ctx = await openDutyOrderReadContext(tx, TENANT, head, first);

      expect(ordersOf(ctx)).toEqual([first]);
      expect(await openOrders(tx)).toEqual([first]);
      expect((await getDutyOrder(tx, ctx, first))?.id).toBe(first);
      expect(await getDutyOrder(tx, ctx, second)).toBeNull();
    });
  });

  test("so does the request of an employee who travels on several orders", async () => {
    await rolledBack(async (tx) => {
      const executor = world.employments.headBidang2;
      const first = await waitingOrder(tx, { executor });
      const second = await waitingOrder(tx, { executor });
      const traveller = world.users.headBidang2;

      expect(ordersOf(await open(tx, traveller, READ))).toEqual(
        [first, second].sort()
      );
      expect(
        ordersOf(await open(tx, traveller, READ, { dutyOrderId: first }))
      ).toEqual([first]);
    });
  });

  test("an order that is not the reader's stays closed when the request names it", async () => {
    await rolledBack(async (tx) => {
      const order = await waitingOrder(tx);

      for (const stranger of [
        world.users.headBidang2,
        world.users.sekretaris,
        world.users.kapus,
        world.users.execBidang
      ]) {
        const ctx = await open(tx, stranger, READ, { dutyOrderId: order });

        expect(ordersOf(ctx)).toEqual([]);
        expect(await openOrders(tx)).toEqual([]);
        expect(await getDutyOrder(tx, ctx, order)).toBeNull();
      }
    });
  });

  test("a step that has not come yet leads its official to no order, by the query alone either", async () => {
    await adminRolledBack(async (tx) => {
      const order = await waitingOrder(tx);
      const next = world.users.sekretaris;

      expect(ordersOf(await open(tx, next, READ))).toEqual([]);

      await decideAs(tx, world.users.headBidang, order, "approve");
      expect(ordersOf(await open(tx, next, READ))).toEqual([order]);
    });
  });

  test("an office leads to orders only with a role that reads by steps, a travel only with one that reads its own", async () => {
    await adminRolledBack(async (tx) => {
      const employee = world.users.creatorBidang2;
      const official = world.users.plhBidang;
      const { id: executor } = await employmentOf(tx, official);

      await standIn(tx, world.units.bidang, employee);
      await waitingOrder(tx, { executor });

      expect(ordersOf(await open(tx, employee, READ))).toEqual([]);
      expect(ordersOf(await open(tx, official, READ))).toEqual([]);
    });
  });

  test("what a request shows of some of its orders is read with their ids alone, and one that is not among its own stays closed", async () => {
    await rolledBack(async (tx) => {
      const first = await waitingOrder(tx);
      const second = await waitingOrder(tx);
      const foreign = await orderElsewhere(tx);
      const ctx = await open(tx, world.users.headBidang, READ);

      expect(
        await withinOrders(tx, ctx, [first, foreign], () => openOrders(tx))
      ).toEqual([first]);
      // The request then goes on with all of them.
      expect(await openOrders(tx)).toEqual([first, second].sort());
    });
  });

  test("REQ-021: the queue goes through the orders that wait for the official, not those they decided on, and holds the same tasks", async () => {
    await rolledBack(async (tx) => {
      const head = world.users.headBidang;
      const decided = await waitingOrder(tx);

      await decideAs(tx, head, decided, "approve");
      await endRequest(tx);

      const waiting = await waitingOrder(tx);
      const everyOrder = await open(tx, head, DECIDE);

      expect(ordersOf(everyOrder)).toEqual([decided, waiting].sort());

      const tasks = await listApprovalTasks(tx, everyOrder, { limit: 50 });
      const ctx = await open(tx, head, DECIDE, { openSteps: true });

      expect(ordersOf(ctx)).toEqual([waiting]);
      // The other order is on the same days for the same executor, and out of this
      // request's reach; the warning about it stays.
      expect(tasks.items).toMatchObject([
        { dutyOrder: { id: waiting }, hasOverlapWarning: true }
      ]);
      expect(await listApprovalTasks(tx, ctx, { limit: 50 })).toEqual(tasks);
    });
  });

  test("REQ-017: a decision goes through the order of its step, also when that step was decided already", async () => {
    await rolledBack(async (tx) => {
      const head = world.users.headBidang;
      const order = await waitingOrder(tx);
      const other = await waitingOrder(tx);
      const step = await openStepOf(tx, order);

      expect(ordersOf(await open(tx, head, DECIDE))).toEqual(
        [order, other].sort()
      );

      const decision = await approveAs(tx, head, step);

      expect(ordersOf(decision.ctx)).toEqual([order]);
      expect(decision.outcome).toBe("ok");
      await endRequest(tx);

      const again = await approveAs(tx, head, step);

      expect(ordersOf(again.ctx)).toEqual([order]);
      expect(again.outcome).toBe("already_decided");
    });
  });

  test("REQ-017: an official who decided an earlier step is told that the next one is not theirs; a stranger learns nothing", async () => {
    await rolledBack(async (tx) => {
      const order = await waitingOrder(tx);

      await decideAs(tx, world.users.headBidang, order, "approve");
      await endRequest(tx);

      const next = await openStepOf(tx, order);

      expect((await approveAs(tx, world.users.headBidang, next)).outcome).toBe(
        "not_office_holder"
      );
      expect((await approveAs(tx, world.users.kapus, next)).outcome).toBe(
        "not_found"
      );
    });
  });

  test("REQ-013: who has left an office still finds what they decided in it, and nothing else of that office", async () => {
    await adminRolledBack(async (tx) => {
      const { users, units } = world;
      const official = users.plhBidang;
      const leave = async (holderId: string) => {
        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Kepala bidang masuk kembali.'
          WHERE id = ${holderId}::uuid
        `;
      };

      const firstTerm = await standIn(tx, units.bidang, official);
      const decided = await waitingOrder(tx);
      const decidedByHead = await waitingOrder(tx);

      await decideAs(tx, official, decided, "approve");
      await decideAs(tx, users.headBidang, decidedByHead, "approve");
      expect(await ordersOfOfficial(tx, official)).toEqual(
        [decided, decidedByHead].sort()
      );

      await leave(firstTerm);
      const laterOrder = await waitingOrder(tx);
      const elsewhere = await orderElsewhere(tx);

      // A term that has run out and one that is still to come open nothing.
      await standIn(tx, units.bidang2, official, {
        from: "2026-01-01T00:00:00Z",
        to: "2026-02-01T00:00:00Z"
      });
      await standIn(tx, units.bidang2, official, {
        from: "2098-01-01T00:00:00Z",
        to: "2099-01-01T00:00:00Z"
      });
      expect(await ordersOfOfficial(tx, official)).toEqual([decided]);

      // Another office opens its own orders beside what is left of the former one.
      const present = await standIn(tx, units.bidang2, official);

      expect(await ordersOfOfficial(tx, official)).toEqual(
        [decided, elsewhere].sort()
      );

      // A second term of the first office opens all of its orders again.
      await leave(present);
      await standIn(tx, units.bidang, official);
      expect(await ordersOfOfficial(tx, official)).toEqual(
        [decided, decidedByHead, laterOrder].sort()
      );
    });
  });

  test("REQ-013: so does who held an office whose term ran out, also while they hold another one of the same unit", async () => {
    await adminRolledBack(async (tx) => {
      const { users, units } = world;
      // Signs the travel orders of the dinas before, during and after this.
      const official = users.plhBidang;
      const term = await standIn(tx, units.d0, official, {
        roleKey: "secretary"
      });
      const decided = await waitingOrder(tx);
      const decidedBySecretary = await waitingOrder(tx);

      for (const [order, secretary] of [
        [decided, official],
        [decidedBySecretary, users.sekretaris]
      ] as const) {
        for (const decider of [users.headBidang, secretary]) {
          await decideAs(tx, decider, order, "approve");
          await endRequest(tx);
        }
      }

      expect(await ordersOfOfficial(tx, official)).toEqual(
        [decided, decidedBySecretary].sort()
      );

      // No time passes in a transaction, so the end of the term moves. The guard of the
      // register refuses that to everybody else.
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`
        UPDATE awcms_ssk_office_holders
        SET effective_to = now() - interval '1 second'
        WHERE id = ${term}::uuid
      `;
      await tx`SET LOCAL session_replication_role = origin`;

      expect(await ordersOfOfficial(tx, official)).toEqual([decided]);
    });
  });

  test("of more orders than a request carries, those the official travels on stay, then what waits for them, then the newest", async () => {
    const orderNo = (n: number) =>
      `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

    try {
      await getAdminSql().begin(async (tx) => {
        // The search for the official's orders reads steps and executors, nothing else of an order.
        await tx`SET LOCAL session_replication_role = replica`;
        await tx`
          INSERT INTO awcms_ssk_approval_steps
            (tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state,
             opened_at, created_at, created_by)
          SELECT ${TENANT}, gen_random_uuid(),
                 ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 1,
                 'unit_head', ${world.units.bidang}::uuid,
                 CASE WHEN n > ${MAX_PROBE_IDS}::int THEN 'open' ELSE 'approved' END,
                 now() - n * interval '1 hour', now() - n * interval '1 hour',
                 ${world.users.creatorBidang}::uuid
          FROM generate_series(1, ${MAX_PROBE_IDS + 1}::int) n
          ORDER BY md5(n::text)
        `;
        await tx`
          INSERT INTO awcms_ssk_duty_order_members
            (tenant_id, duty_order_id, employment_id, is_lead, sort_no, created_by)
          VALUES (${TENANT}, ${orderNo(MAX_PROBE_IDS + 2)}::uuid,
                  ${world.employments.headBidang}::uuid, true, 1,
                  ${world.users.creatorBidang}::uuid)
        `;
        await tx`SET LOCAL session_replication_role = origin`;
        await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
        await tx`SET LOCAL ROLE awcms_app`;

        const kept = new Set(
          ordersOf(await open(tx, world.users.headBidang, READ))
        );

        expect(kept.size).toBe(MAX_PROBE_IDS);
        expect(kept.has(orderNo(MAX_PROBE_IDS + 2))).toBe(true);
        // The oldest of all waits for a decision. The two oldest that do not are left out.
        expect(kept.has(orderNo(MAX_PROBE_IDS + 1))).toBe(true);
        expect(kept.has(orderNo(MAX_PROBE_IDS))).toBe(false);
        expect(kept.has(orderNo(MAX_PROBE_IDS - 1))).toBe(false);

        throw new Rollback("rollback");
      });
    } catch (error) {
      if (!(error instanceof Rollback)) {
        throw error;
      }
    }
  });

  test("REQ-033: every role reads the same of an order in every state, whether the request names it or goes through all of its orders", async () => {
    const { users, units, employments } = world;

    /** One order in each state an order can be in. Those with letters have a cost. */
    async function ordersInEveryState(
      tx: Bun.TransactionSQL
    ): Promise<Record<DutyOrderStatus, string>> {
      const draft = await makeDraft(tx, users.creatorBidang, units.bidang);
      const waiting = await waitingOrder(tx);
      const returned = await waitingOrder(tx);
      const rejected = await waitingOrder(tx);
      const approved = await waitingOrder(tx);
      const cancelled = await readyOrder(
        tx,
        users.creatorBidang,
        units.bidang,
        [employments.execBidang],
        false
      );

      await decideAs(tx, users.headBidang, returned, "return", REASON);
      await endRequest(tx);
      await decideAs(tx, users.headBidang, rejected, "reject", REASON);
      await endRequest(tx);
      await approveAllAs(tx, approved, [
        users.headBidang,
        users.sekretaris,
        users.kadis
      ]);
      await endRequest(tx);

      const cancel = await cancelDutyOrder(
        tx,
        await open(tx, users.creatorBidang, "ssk.duty_orders.cancel"),
        cancelled.id,
        cancelled.rowVersion,
        REASON
      );

      if (cancel.outcome !== "ok") {
        throw new Error(`cancel refused: ${cancel.outcome}`);
      }

      await endRequest(tx);

      const withLetters: string[] = [];

      for (const executor of [
        employments.execBidang,
        (await employmentOf(tx, users.creatorBidang)).id,
        employments.headBidang2
      ]) {
        const order = await waitingOrder(tx, { executor, withCost: true });

        await approveAllAs(tx, order, [
          users.headBidang,
          users.sekretaris,
          users.keuanganDinas,
          users.kadis
        ]);
        await endRequest(tx);

        const operator = await open(
          tx,
          users.operatorDinas,
          "ssk.documents.publish"
        );
        const { rowVersion } = (await getDutyOrder(tx, operator, order))!;
        const issue = await issueDocuments(tx, operator, order, {
          datedOn: "2027-02-03",
          rowVersion
        });

        if (issue.outcome !== "ok") {
          throw new Error(`issue refused: ${issue.outcome}`);
        }

        await endRequest(tx);
        withLetters.push(order);
      }

      const [issued, signed, revoked] = withLetters as [string, string, string];
      const final = await open(tx, users.kadis, "ssk.documents.revoke");
      const letter = (await listDocumentsOfOrder(tx, final, revoked))![0]!;
      const revocation = await revokeDocument(tx, final, letter.id, REASON);

      if (revocation.outcome !== "ok") {
        throw new Error(`revocation refused: ${revocation.outcome}`);
      }

      await endRequest(tx);

      // What the scan of the signed letters leaves behind. It works in a transaction of
      // its own, with a file store, so only its result is written here.
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`
        INSERT INTO awcms_ssk_document_files
          (tenant_id, document_id, document_content_sha256, storage_key, file_sha256,
           byte_size, scan_status, scanned_at, created_by)
        SELECT tenant_id, id, content_sha256, 'contoh/' || id, repeat('a', 64), 1000,
               'clean', now(), ${users.operatorDinas}::uuid
        FROM awcms_ssk_documents
        WHERE duty_order_id = ${signed}::uuid
      `;
      await tx`
        UPDATE awcms_ssk_documents SET status = 'signed'
        WHERE duty_order_id = ${signed}::uuid
      `;
      await tx`
        UPDATE awcms_ssk_duty_orders SET status = 'signed'
        WHERE id = ${signed}::uuid
      `;
      await tx`SET LOCAL session_replication_role = origin`;

      return {
        draft: draft.id,
        in_review: waiting,
        returned,
        rejected,
        approved,
        cancelled: cancelled.id,
        issued,
        signed,
        revoked
      };
    }

    /** What the screens of an order ask the API for, each under its own permission. */
    async function read(
      tx: Bun.SQL,
      reader: string,
      id: string,
      about?: SskRequestFocus
    ) {
      const ctx = await open(tx, reader, READ, about);
      const order = await getDutyOrder(tx, ctx, id);

      return {
        order,
        timeline: order && (await getDutyOrderTimeline(tx, ctx, id)),
        preview:
          order &&
          (await previewApprovalSteps(tx, ctx, id, order.unit.orgLevel)),
        withoutPosition:
          order && (await readMembersWithoutPosition(tx, TENANT, id)),
        costs: await readCosts(
          tx,
          await open(tx, reader, "ssk.duty_costs.read", about),
          id
        ),
        letters: await listDocumentsOfOrder(
          tx,
          await open(tx, reader, "ssk.documents.read", about),
          id
        )
      };
    }

    await adminRolledBack(async (tx) => {
      const orders = await ordersInEveryState(tx);
      const readers = {
        creatorBidang: users.creatorBidang,
        headBidang: users.headBidang,
        sekretaris: users.sekretaris,
        keuanganDinas: users.keuanganDinas,
        kadis: users.kadis,
        headBidang2: users.headBidang2,
        operatorDinas: users.operatorDinas,
        adminDinas,
        auditor: users.auditor,
        kapus: users.kapus
      };
      const seen: Record<string, string[]> = {};

      await tx`SET LOCAL ROLE awcms_app`;

      for (const [reader, userId] of Object.entries(readers)) {
        for (const [state, id] of Object.entries(orders)) {
          const before = await read(tx, userId, id);
          const named = await read(tx, userId, id, { dutyOrderId: id });

          expect({ reader, state, ...named }).toEqual({
            reader,
            state,
            ...before
          });

          if (named.order) {
            expect(named.order.status).toBe(state as DutyOrderStatus);
            (seen[reader] ??= []).push(state);
          }
        }
      }

      // Who reads which order at all, so that the comparison is not one of empty answers.
      // The steps after the one that sent an order back or refused it are closed with it.
      const everyState = Object.keys(orders);
      const handedIn = everyState.filter(
        (state) => state !== "draft" && state !== "cancelled"
      );
      const pastTheHead = handedIn.filter((state) => state !== "in_review");

      expect(seen).toEqual({
        creatorBidang: everyState,
        headBidang: handedIn,
        sekretaris: pastTheHead,
        keuanganDinas: everyState,
        kadis: pastTheHead,
        headBidang2: ["revoked"],
        operatorDinas: everyState,
        adminDinas: everyState,
        auditor: everyState
      });
    });
  });
});
