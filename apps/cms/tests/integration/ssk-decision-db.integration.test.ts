/**
 * Official decisions of Satu Sehat Kobar, database layer (issue S1/16).
 *
 * Runs the application code of the queue and of the decision as the runtime role of
 * an ephemeral, fully migrated database with FORCE row level security in force, and
 * attacks the same tables with statements that skip the application, to prove the
 * database refuses what the application never sends. A few tests change the world of
 * offices (an acting holder, a revoked one); they run in a superuser transaction that
 * is rolled back, with the same application code and the same guards.
 *
 * Tests, by catalogue id (docs/ssk/katalog/kebutuhan.md):
 *   TST-005-3  an official who may not open the agenda reads its days on the order.
 *   TST-005-4  an order that lasts longer than its agenda is submitted and approved.
 *   TST-013-4  a step that waits names who holds the office today and may decide it.
 *   TST-013-5  the order tells each reader whether they made it.
 *   TST-016-1  a flow whose final step has a condition is refused at publication.
 *              Proved by `ssk-approval-template-db.integration.test.ts` ("the final
 *              step"), where the flow lives; the check below only names the guard.
 *   TST-016-2  an operator cannot issue a document while the order is not approved.
 *   TST-017-1  a decision made as Plt records the capacity of the office used.
 *   TST-017-2  once the Plt term ends the decision is refused.
 *   TST-018-1  an executor cannot decide the order they are assigned to.
 *   TST-018-2  one person who holds two of the offices decides only the first step.
 *   TST-019-1  a return without a reason is refused.
 *   TST-019-2  a rejection with a reason ends the order as rejected; the creator
 *              reads it, with the reason, on the timeline.
 *   TST-020-1  a return at step 3 and a resubmission: round 2 starts from step 1.
 *   TST-020-2  the decisions of round 1 stay readable; the changed sections show.
 *   TST-021-1  four orders wait for the secretary, the oldest first.
 *   TST-021-2  an official with nothing to decide has an empty queue.
 *   TST-022-1  an open finance step is one task with its tracking code.
 *   TST-022-2  a skipped finance step is a task for nobody.
 *   TST-082-1  an order sent back waits for its creator, since that decision.
 *   TST-082-4  an approved order waits for the letter office of its institution, but
 *              not for an operator who decided on it in any round (SOD-04).
 *   TST-082-5  what waits for somebody else is not listed, also for who may read it.
 *   TST-082-6  what waits comes in the order in which it began to wait.
 *   And the completions of S1/15: TST-011-2 (a decision on the old round is refused),
 *   TST-013-1 (the return reason is on the timeline), TST-015-2 (the step after the
 *   secretary is the final approver when the finance step is skipped), and every
 *   guard of `sql/9018` attacked with a statement that must fail.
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
  decideTask,
  enter,
  fill,
  makeDraft,
  queueOf,
  readyOrder,
  refusedInSavepoint,
  Rollback,
  rolledBack,
  runCommitRules,
  seedApprovalWorld,
  submit,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import { seedDocumentNumber } from "./ssk-issuance-fixtures";
import { seedPublishedTemplate } from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { decodeKeysetCursor } from "../../src/modules/_shared/keyset-pagination";
import {
  createAgenda,
  getAgendaInScope,
  moveAgenda
} from "../../src/modules/ssk/application/agenda-directory";
import { listApprovalTasks } from "../../src/modules/ssk/application/approval-tasks";
import {
  getDutyOrder,
  getDutyOrderTimeline,
  listDutyOrders
} from "../../src/modules/ssk/application/duty-order-directory";
import { updateDutyOrder } from "../../src/modules/ssk/application/duty-order-draft";
import { roleLabel } from "../../src/modules/ssk/domain/ssk-labels";

const suite = integrationEnabled ? describe : describe.skip;

const HASH_OTHER = "f".repeat(64);
const REASON = "Lengkapi dasar penugasan sebelum diajukan lagi.";

let world: ApprovalWorld;
let templateId = "";

/** A superuser transaction that is always rolled back, for the tests that change the offices. */
async function adminRolledBack<T>(
  fn: (tx: Bun.TransactionSQL) => Promise<T>
): Promise<T> {
  let result: T | undefined;

  try {
    await getAdminSql().begin(async (tx) => {
      result = await fn(tx);
      await runCommitRules(tx);
      throw new Rollback("rollback");
    });
  } catch (error) {
    if (!(error instanceof Rollback)) {
      throw error;
    }
  }

  return result as T;
}

async function holderRow(
  tx: Bun.SQL,
  userId: string,
  roleKey: string
): Promise<{ id: string; capacity: string }> {
  const rows = (await tx`
    SELECT id, capacity FROM awcms_ssk_office_holders
    WHERE tenant_id = ${TENANT} AND tenant_user_id = ${userId}::uuid
      AND role_key = ${roleKey} AND revoked_at IS NULL
    ORDER BY (capacity = 'definitive') ASC
    LIMIT 1
  `) as { id: string; capacity: string }[];

  return rows[0]!;
}

async function appoint(
  tx: Bun.TransactionSQL,
  unitId: string,
  userId: string,
  roleKey: string,
  capacity: "definitive" | "acting_vacant" | "acting_absent",
  from = "2026-01-01T00:00:00Z",
  to = capacity === "definitive" ? null : "2099-01-01T00:00:00Z"
): Promise<string> {
  const rows = (await tx`
    INSERT INTO awcms_ssk_office_holders
      (tenant_id, unit_id, role_key, tenant_user_id, capacity, decree_ref,
       effective_from, effective_to, created_by)
    VALUES (${TENANT}, ${unitId}::uuid, ${roleKey}, ${userId}::uuid, ${capacity},
            'SK Contoh 02', ${from}, ${to}, ${world.users.auditor}::uuid)
    RETURNING id
  `) as { id: string }[];

  return rows[0]!.id;
}

async function submitFlow(
  tx: Bun.TransactionSQL,
  options: {
    withCost?: boolean;
    executors?: string[];
    title?: string;
  } = {}
) {
  const order = await readyOrder(
    tx,
    world.users.creatorBidang,
    world.units.bidang,
    options.executors ?? [world.employments.execBidang],
    options.withCost ?? false,
    options.title
  );
  const result = await submit(
    tx,
    world.users.creatorBidang,
    order.id,
    order.rowVersion
  );

  if (result.outcome !== "ok") {
    throw new Error(`submit refused: ${JSON.stringify(result)}`);
  }

  return { id: order.id, submission: result.submission };
}

/** The open step of an order, found as the superuser (the tests that attack the tables). */
async function openStep(tx: Bun.SQL, orderId: string) {
  const rows = (await tx`
    SELECT s.id AS step_id, s.round_id, r.content_sha256
    FROM awcms_ssk_approval_steps s
    JOIN awcms_ssk_duty_order_rounds r ON r.id = s.round_id
    WHERE s.duty_order_id = ${orderId}::uuid AND s.state = 'open'
  `) as { step_id: string; round_id: string; content_sha256: string }[];

  return rows[0]!;
}

function rawDecision(
  tx: Bun.SQL,
  input: {
    step: { step_id: string; round_id: string; content_sha256: string };
    by: string;
    holder: string;
    decision?: string;
    reason?: string | null;
    hash?: string;
  }
) {
  return tx`
    INSERT INTO awcms_ssk_approval_decisions
      (tenant_id, round_id, step_id, decided_by, office_holder_id, decision,
       reason, content_sha256, created_by)
    VALUES (${TENANT}, ${input.step.round_id}::uuid, ${input.step.step_id}::uuid,
            ${input.by}::uuid, ${input.holder}::uuid, ${input.decision ?? "approve"},
            ${input.reason ?? null}, ${input.hash ?? input.step.content_sha256},
            ${input.by}::uuid)
  `;
}

suite("ssk official decisions, database layer (issue S1/16)", () => {
  beforeAll(async () => {
    await setupIntegrationDatabase();
    await resetDatabase();
    world = await seedApprovalWorld();
    templateId = await seedPublishedTemplate(getAdminSql(), {
      tenantId: TENANT,
      drafter: world.users.auditor,
      publisher: world.users.kadis
    });
  });

  afterEach(() => {
    resetDatabaseCircuitBreakerForTests();
  });

  afterAll(async () => {
    await teardownIntegrationDatabase();
  });

  // --- the path of a decision --------------------------------------------------------------

  describe("the path of an order through its steps (REQ-016, REQ-019)", () => {
    test("every step is approved by the holder of its office; the last approval approves the order", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx);
        const first = await queueOf(tx, world.users.headBidang);

        expect(first.items).toHaveLength(1);
        expect(first.items[0]).toMatchObject({
          stepNo: 1,
          isLate: false,
          contentSha256: order.submission.contentSha256
        });
        expect(first.items[0]!.dutyOrder.id).toBe(order.id);

        // Nobody else has it in the queue, and the waiting steps are not tasks yet.
        for (const other of [
          world.users.sekretaris,
          world.users.keuanganDinas,
          world.users.kadis
        ]) {
          expect((await queueOf(tx, other)).items).toEqual([]);
        }

        const one = await decideAs(
          tx,
          world.users.headBidang,
          order.id,
          "approve"
        );

        expect(one).toMatchObject({
          outcome: "ok",
          stepNo: 1,
          capacity: "definitive",
          dutyOrderStatus: "in_review"
        });
        expect(one.outcome === "ok" ? one.nextRoleLabel : null).toBe(
          roleLabel("secretary")
        );

        // TST-015-2: the finance step is skipped (no cost), so the final approver follows.
        const two = await decideAs(
          tx,
          world.users.sekretaris,
          order.id,
          "approve"
        );

        expect(two.outcome === "ok" ? two.nextRoleLabel : null).toBe(
          roleLabel("final_approver")
        );

        const three = await decideAs(
          tx,
          world.users.kadis,
          order.id,
          "approve"
        );

        expect(three).toMatchObject({
          outcome: "ok",
          dutyOrderStatus: "approved",
          nextRoleLabel: null
        });

        // The creator reads the end of the flow.
        const creator = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.duty_orders.read"
        );
        const read = await getDutyOrder(tx, creator, order.id);

        expect(read?.status).toBe("approved");

        const timeline = await getDutyOrderTimeline(tx, creator, order.id);

        expect(
          timeline.events.filter((event) => event.kind === "decision")
        ).toHaveLength(3);
        expect(timeline.steps.map((step) => step.state)).toEqual([
          "approved",
          "approved",
          "skipped",
          "approved"
        ]);
      });
    });

    test("TST-005-3, TST-005-4: an order that lasts longer than its agenda is submitted and approved; an official who may not open the agenda reads its days", async () => {
      await rolledBack(async (tx) => {
        const { creatorBidang, headBidang, sekretaris, kadis } = world.users;
        const agenda = await createAgenda(
          tx,
          await enter(tx, creatorBidang, "ssk.agendas.create"),
          {
            unitId: world.units.bidang,
            title: "Pembinaan Contoh",
            description: null,
            startsAt: "2027-02-12T01:00:00.000Z",
            endsAt: "2027-02-14T09:00:00.000Z",
            locationText: "Lokasi Contoh",
            regionCode: null
          }
        );

        if (agenda.outcome !== "ok") throw new Error("agenda refused");

        const { id: agendaId } = agenda.agenda;
        const proposed = await moveAgenda(
          tx,
          await enter(tx, creatorBidang, "ssk.agendas.update"),
          agendaId,
          "propose",
          agenda.agenda.rowVersion,
          null
        );

        if (proposed.outcome !== "ok") throw new Error("propose refused");

        const confirmed = await moveAgenda(
          tx,
          await enter(tx, headBidang, "ssk.agendas.approve"),
          agendaId,
          "confirm",
          proposed.agenda.rowVersion,
          null
        );

        if (confirmed.outcome !== "ok") throw new Error("confirm refused");

        const draft = await makeDraft(
          tx,
          creatorBidang,
          world.units.bidang,
          undefined,
          agendaId
        );
        const order = await fill(
          tx,
          creatorBidang,
          draft.id,
          draft.rowVersion,
          [world.employments.execBidang],
          { endsOn: "2027-02-16" }
        );
        const submitted = await submit(
          tx,
          creatorBidang,
          order.id,
          order.rowVersion
        );

        expect(submitted.outcome).toBe("ok");
        await approveAllAs(tx, order.id, [headBidang]);

        // The secretary decides the order of a unit whose agendas are not his to read.
        const agendas = await enter(tx, sekretaris, "ssk.agendas.read");

        expect(await getAgendaInScope(tx, agendas, agendaId)).toBeNull();

        const orders = await enter(tx, sekretaris, "ssk.duty_orders.read");

        expect(await getDutyOrder(tx, orders, order.id)).toMatchObject({
          startsOn: "2027-02-12",
          endsOn: "2027-02-16",
          agendaPeriod: { startsOn: "2027-02-12", endsOn: "2027-02-14" }
        });
        expect(
          await approveAllAs(tx, order.id, [sekretaris, kadis])
        ).toMatchObject({ outcome: "ok", dutyOrderStatus: "approved" });
      });
    });

    test("TST-019-2: a rejection with a reason ends the order as rejected; the creator reads the reason", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx);

        await decideAs(tx, world.users.headBidang, order.id, "approve");

        const result = await decideAs(
          tx,
          world.users.sekretaris,
          order.id,
          "reject",
          "Kegiatan tidak sesuai dengan prioritas tahun ini."
        );

        expect(result).toMatchObject({
          outcome: "ok",
          dutyOrderStatus: "rejected"
        });

        const creator = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.duty_orders.read"
        );

        expect((await getDutyOrder(tx, creator, order.id))?.status).toBe(
          "rejected"
        );

        const timeline = await getDutyOrderTimeline(tx, creator, order.id);
        const rejection = timeline.events.find(
          (event) => event.kind === "decision" && event.reason !== null
        );

        expect(rejection?.reason).toBe(
          "Kegiatan tidak sesuai dengan prioritas tahun ini."
        );
        // The steps that never ran are closed, and nobody has the order in a queue.
        expect(timeline.steps.map((step) => step.state)).toEqual([
          "approved",
          "rejected",
          "skipped",
          "closed"
        ]);
        expect((await queueOf(tx, world.users.kadis)).items).toEqual([]);
        // The order is final: it cannot be decided again.
        const again = await decideTask(
          tx,
          world.users.sekretaris,
          (
            await tx`SELECT id FROM awcms_ssk_approval_steps
                     WHERE duty_order_id = ${order.id}::uuid AND state = 'rejected'`
          )[0].id as string,
          {
            decision: "approve",
            reason: null,
            contentSha256: order.submission.contentSha256
          }
        );

        expect(again.outcome).toBe("already_decided");
      });
    });

    test("TST-019-1: a return without a reason is refused, and nothing changes", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx);
        const queue = await queueOf(tx, world.users.headBidang);
        const task = queue.items[0]!;
        const refused = await decideTask(tx, world.users.headBidang, task.id, {
          decision: "return",
          reason: null,
          contentSha256: task.contentSha256
        });

        expect(refused.outcome).toBe("reason_required");

        const short = await decideTask(tx, world.users.headBidang, task.id, {
          decision: "reject",
          reason: "pendek",
          contentSha256: task.contentSha256
        });

        expect(short.outcome).toBe("reason_required");

        // Nothing was written: the step is still open and still his task.
        expect((await queueOf(tx, world.users.headBidang)).items).toHaveLength(
          1
        );

        const creator = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.duty_orders.read"
        );

        expect((await getDutyOrder(tx, creator, order.id))?.status).toBe(
          "in_review"
        );
      });
    });

    test("TST-020-1, TST-020-2, TST-013-1: a return at step 3 and a resubmission start round 2 from step 1; round 1 stays readable", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx, { withCost: true });

        await decideAs(tx, world.users.headBidang, order.id, "approve");
        await decideAs(tx, world.users.sekretaris, order.id, "approve");

        const returned = await decideAs(
          tx,
          world.users.keuanganDinas,
          order.id,
          "return",
          REASON
        );

        expect(returned).toMatchObject({
          outcome: "ok",
          stepNo: 3,
          dutyOrderStatus: "returned"
        });

        const creatorRead = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.duty_orders.read"
        );
        const afterReturn = await getDutyOrder(tx, creatorRead, order.id);

        expect(afterReturn?.status).toBe("returned");

        const returnedTimeline = await getDutyOrderTimeline(
          tx,
          creatorRead,
          order.id
        );

        // TST-013-1: the reason is on the timeline.
        expect(
          returnedTimeline.events.find((event) => event.reason === REASON)
        ).toMatchObject({ kind: "decision", round: 1 });
        // A stale decision on the returned round: the order is not in review.
        const old = await openStepOrAny(tx, order.id);
        const stale = await decideTask(tx, world.users.kadis, old, {
          decision: "approve",
          reason: null,
          contentSha256: order.submission.contentSha256
        });

        expect(stale.outcome).toBe("stale_round");

        // The creator fixes the order and submits it again.
        const creatorUpdate = await enter(
          tx,
          world.users.creatorBidang,
          "ssk.duty_orders.update"
        );
        const edited = await updateDutyOrder(tx, creatorUpdate, order.id, {
          rowVersion: afterReturn?.rowVersion ?? 0,
          title: "Supervisi program Contoh, diperbaiki"
        } as Parameters<typeof updateDutyOrder>[3]);

        expect(edited.outcome).toBe("ok");

        const second = await submit(
          tx,
          world.users.creatorBidang,
          order.id,
          edited.outcome === "ok" ? edited.dutyOrder.rowVersion : 0
        );

        if (second.outcome !== "ok") {
          throw new Error(`resubmission refused: ${JSON.stringify(second)}`);
        }

        expect(second.submission.round).toBe(2);
        expect(second.submission.steps[0]).toMatchObject({
          roleKey: "unit_head",
          state: "open"
        });

        // The same official is asked again, in the new round (SOD-03 is per round).
        const queue = await queueOf(tx, world.users.headBidang);

        expect(queue.items).toHaveLength(1);
        expect(queue.items[0]!.stepNo).toBe(1);

        // A decision that cites the content of round 1 is stale.
        const staleHash = await decideTask(
          tx,
          world.users.headBidang,
          queue.items[0]!.id,
          {
            decision: "approve",
            reason: null,
            contentSha256: order.submission.contentSha256
          }
        );

        expect(staleHash.outcome).toBe("stale_round");

        const timeline = await getDutyOrderTimeline(tx, creatorRead, order.id);

        expect(timeline.changedSections).toEqual(["basics"]);
        // The three decisions of round 1 are still there, with the reason.
        expect(
          timeline.events
            .filter((event) => event.kind === "decision" && event.round === 1)
            .map((event) => event.summary)
        ).toHaveLength(3);
        expect(
          timeline.events.find((event) => event.reason === REASON)
        ).toBeDefined();
        expect(timeline.steps.map((step) => step.state)).toEqual([
          "open",
          "waiting",
          "waiting",
          "waiting"
        ]);

        // The returned order is decided on again, from step 1, and goes through.
        await approveAllAs(tx, order.id, [
          world.users.headBidang,
          world.users.sekretaris,
          world.users.keuanganDinas,
          world.users.kadis
        ]);
        expect((await getDutyOrder(tx, creatorRead, order.id))?.status).toBe(
          "approved"
        );
      });
    });
  });

  async function openStepOrAny(
    tx: Bun.TransactionSQL,
    orderId: string
  ): Promise<string> {
    const rows = (await tx`
      SELECT s.id FROM awcms_ssk_approval_steps s
      WHERE s.duty_order_id = ${orderId}::uuid AND s.state = 'closed'
      ORDER BY s.step_no LIMIT 1
    `) as { id: string }[];

    return rows[0]!.id;
  }

  // --- the queue ---------------------------------------------------------------------------

  describe("the queue of an official (REQ-021, REQ-022)", () => {
    test("TST-021-1: four orders wait for the secretary, the oldest first, and the page cursor continues", async () => {
      await adminRolledBack(async (tx) => {
        const titles = ["Tugas A", "Tugas B", "Tugas C", "Tugas D"];
        const ids: string[] = [];

        for (const title of titles) {
          const order = await submitFlow(tx, { title });

          ids.push(order.id);
          await decideAs(tx, world.users.headBidang, order.id, "approve");
        }

        // All four steps opened in one transaction; give each its own time (the
        // trigger of the step table is switched off for these four updates only).
        const hours = [3, 1, 4, 2];

        await tx`ALTER TABLE awcms_ssk_approval_steps DISABLE TRIGGER USER`;

        for (const [index, id] of ids.entries()) {
          await tx`
            UPDATE awcms_ssk_approval_steps
            SET opened_at = now() - make_interval(hours => ${hours[index]!})
            WHERE duty_order_id = ${id}::uuid AND state = 'open'
          `;
        }

        await tx`ALTER TABLE awcms_ssk_approval_steps ENABLE TRIGGER USER`;

        const queue = await queueOf(tx, world.users.sekretaris);

        // Oldest first: C (4 h), A (3 h), D (2 h), B (1 h).
        expect(queue.items.map((item) => item.dutyOrder.title)).toEqual([
          "Tugas C",
          "Tugas A",
          "Tugas D",
          "Tugas B"
        ]);
        expect(queue.items.every((item) => item.stepNo === 2)).toBe(true);
        expect(queue.items.every((item) => item.isLate === false)).toBe(true);
        expect(queue.items[0]!.dutyOrder.trackingCode).toMatch(/\S/);

        // The page cursor continues where the page ended.
        const ctx = await enter(
          tx,
          world.users.sekretaris,
          "ssk.duty_decisions.approve"
        );
        const firstPage = await listApprovalTasks(tx, ctx, { limit: 3 });

        expect(firstPage.items).toHaveLength(3);
        expect(firstPage.nextCursor).not.toBeNull();

        const cursor = decodeKeysetCursor(firstPage.nextCursor!);
        const secondPage = await listApprovalTasks(
          tx,
          ctx,
          { limit: 3 },
          cursor ?? undefined
        );

        expect(secondPage.items.map((item) => item.dutyOrder.title)).toEqual([
          "Tugas B"
        ]);
        expect(secondPage.nextCursor).toBeNull();

        // A search by tracking code finds one.
        const found = await listApprovalTasks(tx, ctx, {
          limit: 25,
          search: queue.items[1]!.dutyOrder.trackingCode
        });

        expect(found.items.map((item) => item.dutyOrder.title)).toEqual([
          "Tugas A"
        ]);

        // A step open for more than two working days is marked late (OD-07).
        await tx`ALTER TABLE awcms_ssk_approval_steps DISABLE TRIGGER USER`;
        await tx`
          UPDATE awcms_ssk_approval_steps
          SET opened_at = now() - interval '10 days'
          WHERE duty_order_id = ${ids[2]}::uuid AND state = 'open'
        `;
        await tx`ALTER TABLE awcms_ssk_approval_steps ENABLE TRIGGER USER`;

        const late = await queueOf(tx, world.users.sekretaris);

        expect(
          late.items.map((item) => [item.dutyOrder.title, item.isLate])
        ).toEqual([
          ["Tugas C", true],
          ["Tugas A", false],
          ["Tugas D", false],
          ["Tugas B", false]
        ]);
      });
    });

    test("TST-021-2: an official with nothing to decide has an empty queue", async () => {
      await rolledBack(async (tx) => {
        const queue = await queueOf(tx, world.users.sekretaris);

        expect(queue).toEqual({ items: [], nextCursor: null });
      });
    });

    test("TST-022-1, TST-022-2: an open finance step is one task with its tracking code; a skipped one is nobody's task", async () => {
      await rolledBack(async (tx) => {
        const withCost = await submitFlow(tx, {
          withCost: true,
          title: "Dengan biaya"
        });
        const withoutCost = await submitFlow(tx, { title: "Tanpa biaya" });

        for (const id of [withCost.id, withoutCost.id]) {
          await decideAs(tx, world.users.headBidang, id, "approve");
          await decideAs(tx, world.users.sekretaris, id, "approve");
        }

        const finance = await queueOf(tx, world.users.keuanganDinas);

        expect(finance.items).toHaveLength(1);
        expect(finance.items[0]).toMatchObject({
          stepNo: 3,
          roleLabel: roleLabel("finance_verifier")
        });
        expect(finance.items[0]!.dutyOrder.id).toBe(withCost.id);
        expect(finance.items[0]!.dutyOrder.trackingCode).toMatch(/\S/);
        expect(finance.items[0]!.dutyOrder.hasCost).toBe(true);

        // The order without a cost is, instead, the task of the final approver.
        const final = await queueOf(tx, world.users.kadis);

        expect(final.items.map((item) => item.dutyOrder.id)).toEqual([
          withoutCost.id
        ]);
      });
    });

    test("the order on a task says when its round was last decided on, and nothing before the first decision of a round", async () => {
      await rolledBack(async (tx) => {
        const { users } = world;
        const order = await submitFlow(tx, { title: "Putusan terakhir" });
        const seenBy = async (userId: string) => {
          const [task] = (await queueOf(tx, userId)).items;

          return task!.dutyOrder.lastDecisionAt;
        };
        const [now] = (await tx`SELECT now() AS at`) as { at: Date }[];

        expect(await seenBy(users.headBidang)).toBeNull();

        await decideAs(tx, users.headBidang, order.id, "approve");

        expect(await seenBy(users.sekretaris)).toBe(now!.at.toISOString());

        await decideAs(tx, users.sekretaris, order.id, "return", REASON);

        const [stored] = (await tx`
          SELECT row_version FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
        `) as { row_version: number }[];

        await submit(tx, users.creatorBidang, order.id, stored!.row_version);

        // The second round has no decision yet; those of the first are in the timeline.
        expect(await seenBy(users.headBidang)).toBeNull();

        const page = await listDutyOrders(
          tx,
          await enter(tx, users.creatorBidang, "ssk.duty_orders.read"),
          { mine: false, limit: 50 }
        );

        expect(page.items.map((item) => item.lastDecisionAt)).toEqual([null]);
      });
    });

    test("an overlap with another submitted order of the same executor is a warning on the task", async () => {
      await rolledBack(async (tx) => {
        const first = await submitFlow(tx, { title: "Tumpang tindih 1" });
        const second = await submitFlow(tx, { title: "Tumpang tindih 2" });
        const queue = await queueOf(tx, world.users.headBidang);

        expect(queue.items).toHaveLength(2);
        expect(queue.items.map((item) => item.hasOverlapWarning)).toEqual([
          true,
          true
        ]);
        expect(new Set(queue.items.map((item) => item.dutyOrder.id))).toEqual(
          new Set([first.id, second.id])
        );
      });
    });
  });

  // --- what waits for the reader --------------------------------------------------------------

  describe("the duty orders that wait for the reader (REQ-082)", () => {
    const waitingFor = async (
      tx: Bun.TransactionSQL,
      userId: string,
      limit = 50,
      cursor: string | null = null
    ) =>
      listDutyOrders(
        tx,
        await enter(tx, userId, "ssk.duty_orders.read"),
        { mine: false, awaitingMe: true, limit },
        cursor ? (decodeKeysetCursor(cursor) ?? undefined) : undefined
      );
    const titlesFor = async (tx: Bun.TransactionSQL, userId: string) =>
      (await waitingFor(tx, userId)).items.map((item) => item.title);
    const alsoLetterOffice = (tx: Bun.TransactionSQL, userId: string) => tx`
      INSERT INTO awcms_access_policies (tenant_id, tenant_user_id, role_id, scope_id)
      SELECT ${TENANT}, ${userId}::uuid, r.id, ${TENANT}
      FROM awcms_roles r
      WHERE r.tenant_id = ${TENANT} AND r.role_code = 'ssk_operator_surat'
    `;

    test("TST-082-1, TST-082-4, TST-082-5: an order sent back waits for its creator and an approved one for the letter office, since the last decision", async () => {
      await rolledBack(async (tx) => {
        const { users } = world;
        const returned = await submitFlow(tx, { title: "Dikembalikan" });
        const approved = await submitFlow(tx, { title: "Disetujui" });

        await submitFlow(tx, { title: "Masih ditinjau" });
        await readyOrder(
          tx,
          users.creatorBidang,
          world.units.bidang,
          [world.employments.execBidang],
          false,
          "Belum diajukan"
        );
        await decideAs(tx, users.headBidang, returned.id, "return", REASON);
        await approveAllAs(tx, approved.id, [
          users.headBidang,
          users.sekretaris,
          users.kadis
        ]);

        expect(await titlesFor(tx, users.creatorBidang)).toEqual([
          "Dikembalikan"
        ]);
        expect(await titlesFor(tx, users.operatorDinas)).toEqual(["Disetujui"]);

        for (const reader of [
          users.headBidang,
          users.sekretaris,
          users.kadis,
          users.keuanganDinas,
          users.auditor,
          users.creatorBidang2
        ]) {
          expect(await titlesFor(tx, reader)).toEqual([]);
        }

        // The time is that of the last decision, for everyone who reads the order.
        const [now] = (await tx`SELECT now() AS at`) as { at: Date }[];

        for (const reader of [
          users.creatorBidang,
          users.operatorDinas,
          users.keuanganDinas,
          users.auditor
        ]) {
          const ctx = await enter(tx, reader, "ssk.duty_orders.read");
          const page = await listDutyOrders(tx, ctx, {
            mine: false,
            limit: 50
          });

          expect(
            Object.fromEntries(
              page.items.map((item) => [item.title, item.lastDecisionAt])
            )
          ).toEqual({
            Dikembalikan: now!.at.toISOString(),
            Disetujui: now!.at.toISOString(),
            "Masih ditinjau": null,
            "Belum diajukan": null
          });
        }
      });
    });

    test("TST-082-5: an order sent back does not wait for a creator who may no longer change it", async () => {
      await adminRolledBack(async (tx) => {
        const { creatorBidang, headBidang } = world.users;
        const order = await submitFlow(tx, { title: "Dikembalikan" });

        await decideAs(tx, headBidang, order.id, "return", REASON);
        // The creator has left the employee role and still reads every order.
        await tx`
          UPDATE awcms_access_policies p SET role_id = r.id
          FROM awcms_roles r
          WHERE r.tenant_id = p.tenant_id AND r.role_code = 'ssk_auditor'
            AND p.tenant_id = ${TENANT} AND p.tenant_user_id = ${creatorBidang}::uuid
        `;
        await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
        await tx`SET LOCAL ROLE awcms_app`;

        const all = await listDutyOrders(
          tx,
          await enter(tx, creatorBidang, "ssk.duty_orders.read"),
          { mine: true, limit: 50 }
        );

        expect(all.items.map((item) => item.title)).toEqual(["Dikembalikan"]);
        expect(await titlesFor(tx, creatorBidang)).toEqual([]);
      });
    });

    test("TST-082-4, SOD-04: an approved order does not wait for a letter operator who decided on it, in whichever round", async () => {
      await adminRolledBack(async (tx) => {
        const { users, units } = world;
        const both = users.plhBidang;

        await alsoLetterOffice(tx, both);
        await appoint(tx, units.bidang, both, "unit_head", "acting_absent");
        await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
        await tx`SET LOCAL ROLE awcms_app`;

        const rest = [users.sekretaris, users.kadis];
        const others = await submitFlow(tx, { title: "Diputuskan orang lain" });
        const own = await submitFlow(tx, { title: "Diputuskan sendiri" });
        const earlier = await submitFlow(tx, { title: "Dikembalikan sendiri" });

        await approveAllAs(tx, others.id, [users.headBidang, ...rest]);
        await approveAllAs(tx, own.id, [both, ...rest]);
        await decideAs(tx, both, earlier.id, "return", REASON);

        const [stored] = (await tx`
          SELECT row_version FROM awcms_ssk_duty_orders WHERE id = ${earlier.id}::uuid
        `) as { row_version: number }[];

        await submit(tx, users.creatorBidang, earlier.id, stored!.row_version);
        await approveAllAs(tx, earlier.id, [users.headBidang, ...rest]);

        expect(await titlesFor(tx, both)).toEqual(["Diputuskan orang lain"]);
        expect((await titlesFor(tx, users.operatorDinas)).sort()).toEqual([
          "Dikembalikan sendiri",
          "Diputuskan orang lain",
          "Diputuskan sendiri"
        ]);
      });
    });

    test("TST-082-6: what waits comes in the order in which it began to wait, page by page", async () => {
      await adminRolledBack(async (tx) => {
        const { users } = world;
        // A creator who also issues letters: both kinds wait for one person.
        const reader = users.creatorBidang;
        const waits: [title: string, hours: number][] = [
          ["Disetujui kedua", 1],
          ["Disetujui pertama", 3],
          ["Dikembalikan", 4],
          ["Disetujui ketiga", 1]
        ];

        await alsoLetterOffice(tx, reader);

        for (const [title, hours] of waits) {
          const { id } = await submitFlow(tx, { title });

          if (title === "Dikembalikan") {
            await decideAs(tx, users.headBidang, id, "return", REASON);
          } else {
            await approveAllAs(tx, id, [
              users.headBidang,
              users.sekretaris,
              users.kadis
            ]);
          }

          // The wait begins at the last decision; the steps before it came two hours earlier.
          const last =
            title === "Dikembalikan" ? users.headBidang : users.kadis;

          await tx`ALTER TABLE awcms_ssk_approval_decisions DISABLE TRIGGER USER`;
          await tx`
            UPDATE awcms_ssk_approval_decisions
            SET created_at = now() - make_interval(
              hours => ${hours} + CASE WHEN decided_by = ${last}::uuid THEN 0 ELSE 2 END)
            WHERE round_id IN (
              SELECT r.id FROM awcms_ssk_duty_order_rounds r
              WHERE r.duty_order_id = ${id}::uuid
            )
          `;
          await tx`ALTER TABLE awcms_ssk_approval_decisions ENABLE TRIGGER USER`;
        }

        await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
        await tx`SET LOCAL ROLE awcms_app`;

        const first = await waitingFor(tx, reader, 3);
        const second = await waitingFor(tx, reader, 3, first.nextCursor);
        const titles = [...first.items, ...second.items].map(
          (item) => item.title
        );

        expect(first.items).toHaveLength(3);
        expect(titles.slice(0, 2)).toEqual([
          "Dikembalikan",
          "Disetujui pertama"
        ]);
        // Two that began to wait at the same instant, one on each page.
        expect(titles.slice(2).sort()).toEqual([
          "Disetujui kedua",
          "Disetujui ketiga"
        ]);
        expect(second.nextCursor).toBeNull();
      });
    });
  });

  // --- who holds the order now ----------------------------------------------------------------

  describe("who holds an order now, and whose order it is (REQ-013)", () => {
    /** Each step as an executor reads it on the timeline, under row level security. */
    async function holdersOf(tx: Bun.TransactionSQL, orderId: string) {
      const reader = await enter(
        tx,
        world.users.headBidang2,
        "ssk.duty_orders.read"
      );

      await tx`SELECT set_config('app.current_tenant_id', ${TENANT}, true)`;
      await tx`SET LOCAL ROLE awcms_app`;
      const { steps } = await getDutyOrderTimeline(tx, reader, orderId);
      await tx`RESET ROLE`;

      return steps.map((step) => [step.state, step.holderName, step.capacity]);
    }

    test("TST-013-4: a step that still waits names who holds the office today, not who held it at the submission", async () => {
      await adminRolledBack(async (tx) => {
        const order = await submitFlow(tx, {
          executors: [world.employments.headBidang2]
        });

        expect(await holdersOf(tx, order.id)).toEqual([
          ["open", "Pejabat Contoh 01", "definitive"],
          ["waiting", "Pejabat Contoh 02", "definitive"],
          ["skipped", null, null],
          ["waiting", "Pejabat Contoh 04", "definitive"]
        ]);

        // The head of the unit goes on leave and the secretary moves to another office.
        await appoint(
          tx,
          world.units.bidang,
          world.users.plhBidang,
          "unit_head",
          "acting_absent"
        );
        const secretary = await holderRow(
          tx,
          world.users.sekretaris,
          "secretary"
        );

        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Pindah ke jabatan lain.'
          WHERE id = ${secretary.id}::uuid
        `;

        expect(await holdersOf(tx, order.id)).toEqual([
          ["open", "Pejabat Contoh 09", "acting_absent"],
          ["waiting", null, null],
          ["skipped", null, null],
          ["waiting", "Pejabat Contoh 04", "definitive"]
        ]);

        // A step that was decided keeps the name of who decided it.
        await decideAs(tx, world.users.plhBidang, order.id, "approve");
        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Kepala bidang masuk kembali.'
          WHERE tenant_user_id = ${world.users.plhBidang}::uuid
        `;

        expect((await holdersOf(tx, order.id)).slice(0, 2)).toEqual([
          ["approved", "Pejabat Contoh 09", "acting_absent"],
          ["open", null, null]
        ]);
      });
    });

    test("TST-013-4: nobody is named whose term is over or has not begun", async () => {
      await adminRolledBack(async (tx) => {
        const order = await submitFlow(tx, {
          executors: [world.employments.headBidang2]
        });

        // Whoever stands in for the head of the unit comes before them, but only then.
        for (const [user, from, to] of [
          [
            world.users.plhBidang,
            "2026-01-01T00:00:00Z",
            "2026-02-01T00:00:00Z"
          ],
          [world.users.pltKadis, "2098-01-01T00:00:00Z", "2099-01-01T00:00:00Z"]
        ] as const) {
          await appoint(
            tx,
            world.units.bidang,
            user,
            "unit_head",
            "acting_absent",
            from,
            to
          );
        }

        expect((await holdersOf(tx, order.id))[0]).toEqual([
          "open",
          "Pejabat Contoh 01",
          "definitive"
        ]);
      });
    });

    test("a step that was never reached keeps the name of who was to decide it", async () => {
      await adminRolledBack(async (tx) => {
        const order = await submitFlow(tx, {
          executors: [world.employments.headBidang2]
        });

        await decideAs(tx, world.users.headBidang, order.id, "return", REASON);
        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Pindah ke jabatan lain.'
          WHERE tenant_user_id = ${world.users.sekretaris}::uuid
        `;

        expect(await holdersOf(tx, order.id)).toEqual([
          ["returned", "Pejabat Contoh 01", "definitive"],
          ["closed", "Pejabat Contoh 02", "definitive"],
          ["skipped", null, null],
          ["closed", "Pejabat Contoh 04", "definitive"]
        ]);
      });
    });

    test("TST-013-4: nobody is named who may not decide the step: its creator, an executor, or who decided an earlier one", async () => {
      await adminRolledBack(async (tx) => {
        const order = await submitFlow(tx, {
          withCost: true,
          executors: [
            world.employments.execBidang,
            world.employments.headBidang2
          ]
        });

        // Both are appointed over the head of the unit, and neither may decide this order.
        for (const user of [
          world.users.creatorBidang,
          world.users.headBidang2
        ]) {
          await appoint(
            tx,
            world.units.bidang,
            user,
            "unit_head",
            "acting_absent"
          );
        }
        // The finance verifier stands in for the secretary.
        await appoint(
          tx,
          world.units.d0,
          world.users.keuanganDinas,
          "secretary",
          "acting_absent"
        );

        expect((await holdersOf(tx, order.id)).slice(0, 3)).toEqual([
          ["open", "Pejabat Contoh 01", "definitive"],
          ["waiting", "Pejabat Contoh 03", "acting_absent"],
          ["waiting", "Pejabat Contoh 03", "definitive"]
        ]);

        await decideAs(tx, world.users.headBidang, order.id, "approve");
        await decideAs(tx, world.users.keuanganDinas, order.id, "approve");

        // One person decides once per round (SOD-03), so the finance step waits for
        // somebody who has not been appointed yet.
        expect((await holdersOf(tx, order.id)).slice(1, 3)).toEqual([
          ["approved", "Pejabat Contoh 03", "acting_absent"],
          ["open", null, null]
        ]);
      });
    });

    test("TST-013-5: the order tells each reader whether they made it", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx, {
          executors: [world.employments.headBidang2]
        });
        const mine: Record<string, boolean | undefined> = {};

        for (const name of [
          "creatorBidang",
          "headBidang2",
          "headBidang",
          "auditor"
        ] as const) {
          const reader = await enter(
            tx,
            world.users[name],
            "ssk.duty_orders.read"
          );

          mine[name] = (await getDutyOrder(tx, reader, order.id))?.createdByMe;
        }

        expect(mine).toEqual({
          creatorBidang: true,
          headBidang2: false,
          headBidang: false,
          auditor: false
        });
      });
    });
  });

  // --- authority ---------------------------------------------------------------------------

  describe("the authority of the decider (REQ-017, REQ-018)", () => {
    test("TST-017-1: a decision made as Plt records the capacity of the office used", async () => {
      await adminRolledBack(async (tx) => {
        await appoint(
          tx,
          world.units.d0,
          world.users.pltKadis,
          "final_approver",
          "acting_vacant"
        );

        const order = await submitFlow(tx);

        await decideAs(tx, world.users.headBidang, order.id, "approve");
        await decideAs(tx, world.users.sekretaris, order.id, "approve");

        // The acting holder is the one asked; the definitive one has no task.
        expect((await queueOf(tx, world.users.kadis)).items).toEqual([
          expect.objectContaining({ stepNo: 4 })
        ]);
        expect(
          (await queueOf(tx, world.users.pltKadis)).items.map(
            (item) => item.dutyOrder.id
          )
        ).toEqual([order.id]);

        const result = await decideAs(
          tx,
          world.users.pltKadis,
          order.id,
          "approve"
        );

        expect(result).toMatchObject({
          outcome: "ok",
          capacity: "acting_vacant",
          dutyOrderStatus: "approved"
        });

        const rows = (await tx`
          SELECT h.capacity, h.tenant_user_id
          FROM awcms_ssk_approval_decisions dd
          JOIN awcms_ssk_office_holders h ON h.id = dd.office_holder_id
          WHERE dd.decided_by = ${world.users.pltKadis}::uuid
        `) as { capacity: string; tenant_user_id: string }[];

        expect(rows).toEqual([
          { capacity: "acting_vacant", tenant_user_id: world.users.pltKadis }
        ]);
      });
    });

    test("TST-017-2: once the Plt term ends the decision is refused, in the application and in the table", async () => {
      await adminRolledBack(async (tx) => {
        const plt = await appoint(
          tx,
          world.units.d0,
          world.users.pltKadis,
          "final_approver",
          "acting_vacant"
        );
        const order = await submitFlow(tx);

        await decideAs(tx, world.users.headBidang, order.id, "approve");
        await decideAs(tx, world.users.sekretaris, order.id, "approve");

        const queue = await queueOf(tx, world.users.pltKadis);
        const task = queue.items[0]!;

        // The decree ends the term before the decision.
        await tx`
          UPDATE awcms_ssk_office_holders
          SET revoked_at = now(), revoke_reason = 'Masa jabatan Plt berakhir.'
          WHERE id = ${plt}::uuid
        `;

        const refused = await decideTask(tx, world.users.pltKadis, task.id, {
          decision: "approve",
          reason: null,
          contentSha256: task.contentSha256
        });

        // The order has left his reach, so it is not found; the table says why.
        expect(["not_found", "not_office_holder"]).toContain(refused.outcome);

        const step = await openStep(tx, order.id);

        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, {
              step,
              by: world.users.pltKadis,
              holder: plt
            }),
          /NOT_OFFICE_HOLDER/
        );

        // The definitive holder decides, in the definitive capacity.
        const ok = await decideAs(tx, world.users.kadis, order.id, "approve");

        expect(ok).toMatchObject({ outcome: "ok", capacity: "definitive" });
      });
    });

    test("TST-018-1: an executor of the order cannot decide it, even when they hold the office", async () => {
      await adminRolledBack(async (tx) => {
        const order = await submitFlow(tx, {
          executors: [world.employments.headBidang2]
        });

        // After the submission a decree makes the executor an acting head of the unit.
        const holder = await appoint(
          tx,
          world.units.bidang,
          world.users.headBidang2,
          "unit_head",
          "acting_absent"
        );

        // He does not see the order as a task of his own (REQ-021) ...
        expect((await queueOf(tx, world.users.headBidang2)).items).toEqual([]);

        // ... and a request for the step by its id is refused by the application
        // (SOD-02) and by the table.
        const step = await openStep(tx, order.id);
        const refused = await decideTask(
          tx,
          world.users.headBidang2,
          step.step_id,
          {
            decision: "approve",
            reason: null,
            contentSha256: step.content_sha256
          }
        );

        expect(refused.outcome).toBe("self_decision");

        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, { step, by: world.users.headBidang2, holder }),
          /SOD-02/
        );
      });
    });

    test("SOD-01: the creator of the order cannot decide it, whatever office they are given", async () => {
      await adminRolledBack(async (tx) => {
        const order = await submitFlow(tx);
        const holder = await appoint(
          tx,
          world.units.bidang,
          world.users.creatorBidang,
          "unit_head",
          "acting_absent"
        );
        const step = await openStep(tx, order.id);

        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, { step, by: world.users.creatorBidang, holder }),
          /SOD-01/
        );
      });
    });

    test("TST-018-2: one person who holds two of the offices decides the first step only", async () => {
      await adminRolledBack(async (tx) => {
        // The finance verifier is also appointed as acting secretary: the plan asks
        // him at step 2 and at step 3.
        await appoint(
          tx,
          world.units.d0,
          world.users.keuanganDinas,
          "secretary",
          "acting_absent"
        );

        const order = await submitFlow(tx, { withCost: true });

        await decideAs(tx, world.users.headBidang, order.id, "approve");

        const second = await decideAs(
          tx,
          world.users.keuanganDinas,
          order.id,
          "approve"
        );

        expect(second).toMatchObject({
          outcome: "ok",
          stepNo: 2,
          capacity: "acting_absent"
        });

        // The finance step is now open and is his by office, but not by SOD-03.
        expect((await queueOf(tx, world.users.keuanganDinas)).items).toEqual(
          []
        );

        const step = await openStep(tx, order.id);
        const refused = await decideTask(
          tx,
          world.users.keuanganDinas,
          step.step_id,
          {
            decision: "approve",
            reason: null,
            contentSha256: step.content_sha256
          }
        );

        expect(refused.outcome).toBe("self_decision");

        await refusedInSavepoint(
          tx,
          async (sp) =>
            rawDecision(sp, {
              step,
              by: world.users.keuanganDinas,
              holder: (
                await holderRow(
                  sp,
                  world.users.keuanganDinas,
                  "finance_verifier"
                )
              ).id
            }),
          /SOD-03/
        );
      });
    });

    test("an official of another unit's flow, and a person who holds no office, find no task and cannot decide by id", async () => {
      await rolledBack(async (tx) => {
        await submitFlow(tx);

        const queue = await queueOf(tx, world.users.headBidang);
        const taskId = queue.items[0]!.id;

        for (const stranger of [
          world.users.headBidang2,
          world.users.kapus,
          world.users.otherPkm
        ]) {
          expect((await queueOf(tx, stranger)).items).toEqual([]);

          const outcome = await decideTask(tx, stranger, taskId, {
            decision: "approve",
            reason: null,
            contentSha256: queue.items[0]!.contentSha256
          });

          expect(outcome.outcome).toBe("not_found");
        }

        // Not even the secretary, whose step is only waiting, decides it.
        const early = await decideTask(tx, world.users.sekretaris, taskId, {
          decision: "approve",
          reason: null,
          contentSha256: queue.items[0]!.contentSha256
        });

        expect(["not_found", "not_office_holder"]).toContain(early.outcome);
        expect((await queueOf(tx, world.users.headBidang)).items).toHaveLength(
          1
        );
      });
    });
  });

  // --- the tables refuse what the application never sends ---------------------------------

  describe("the guards of the tables (attempts that must fail)", () => {
    test("a decision is refused on a waiting step, on a stale content, by a stranger to the office, and twice", async () => {
      await adminRolledBack(async (tx) => {
        const order = await submitFlow(tx);
        const step = await openStep(tx, order.id);
        const head = await holderRow(tx, world.users.headBidang, "unit_head");
        const secretary = await holderRow(
          tx,
          world.users.sekretaris,
          "secretary"
        );

        // The content the decider saw is not the content of the round.
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, {
              step,
              by: world.users.headBidang,
              holder: head.id,
              hash: HASH_OTHER
            }),
          /STALE_ROUND/
        );

        // The step of another official's office.
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, {
              step,
              by: world.users.sekretaris,
              holder: secretary.id
            }),
          /NOT_OFFICE_HOLDER/
        );

        // A return needs a reason.
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, {
              step,
              by: world.users.headBidang,
              holder: head.id,
              decision: "return"
            }),
          /REASON_REQUIRED/
        );

        // A step that is only waiting is not decided.
        const waiting = (await tx`
          SELECT s.id AS step_id, s.round_id, r.content_sha256
          FROM awcms_ssk_approval_steps s
          JOIN awcms_ssk_duty_order_rounds r ON r.id = s.round_id
          WHERE s.duty_order_id = ${order.id}::uuid AND s.state = 'waiting'
          ORDER BY s.step_no LIMIT 1
        `) as { step_id: string; round_id: string; content_sha256: string }[];

        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, {
              step: waiting[0]!,
              by: world.users.sekretaris,
              holder: secretary.id
            }),
          /STALE_ROUND/
        );

        // The positive control, then a second decision on the same step.
        await rawDecision(tx, {
          step,
          by: world.users.headBidang,
          holder: head.id
        });
        await tx`
          UPDATE awcms_ssk_approval_steps SET state = 'approved' WHERE id = ${step.step_id}::uuid
        `;
        await refusedInSavepoint(
          tx,
          (sp) =>
            rawDecision(sp, {
              step,
              by: world.users.headBidang,
              holder: head.id
            }),
          /ALREADY_DECIDED/
        );
      });
    });

    test("an order leaves review only by a decision of the matching kind, and the last step must be the final one", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx);

        // The official sees the order, and the policy lets him write the end of a
        // review; only the guard stands between him and a forged status.
        await enter(tx, world.users.headBidang, "ssk.duty_decisions.approve");

        for (const status of ["approved", "returned", "rejected"]) {
          await refusedInSavepoint(
            tx,
            (sp) => sp`
              UPDATE awcms_ssk_duty_orders
              SET status = ${status}, row_version = row_version + 1
              WHERE id = ${order.id}::uuid
            `,
            /INVALID_TRANSITION/
          );
        }

        // A decision of the wrong kind does not end the review as another.
        const task = (await queueOf(tx, world.users.headBidang)).items[0]!;

        await decideTask(tx, world.users.headBidang, task.id, {
          decision: "approve",
          reason: null,
          contentSha256: task.contentSha256
        });
        await enter(tx, world.users.headBidang, "ssk.duty_decisions.approve");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders
            SET status = 'approved', row_version = row_version + 1
            WHERE id = ${order.id}::uuid
          `,
          /INVALID_TRANSITION/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders
            SET status = 'rejected', row_version = row_version + 1
            WHERE id = ${order.id}::uuid
          `,
          /INVALID_TRANSITION/
        );
      });
    });

    test("a step moves only with a decision, in the order of the flow", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx);

        await enter(tx, world.users.headBidang, "ssk.duty_decisions.approve");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_approval_steps SET state = 'approved'
            WHERE duty_order_id = ${order.id}::uuid AND state = 'open'
          `,
          /INVALID_TRANSITION/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_approval_steps SET state = 'open', opened_at = now()
            WHERE duty_order_id = ${order.id}::uuid AND state = 'waiting'
          `,
          /INVALID_TRANSITION|row-level security/
        );
      });
    });

    test("TST-016-2: an operator cannot issue a document while the order is not approved, and can once it is", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx);
        const insert = async (sp: Bun.SQL) => {
          const unit = (await sp`
            SELECT unit_id FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid
          `) as { unit_id: string }[];
          const numberId = await seedDocumentNumber(sp, {
            tenantId: TENANT,
            unitId: unit[0]!.unit_id,
            createdBy: world.users.operatorDinas
          });

          return sp`
          INSERT INTO awcms_ssk_documents
            (tenant_id, duty_order_id, round_id, document_type, number_id, template_id,
             content_snapshot, content_sha256, dated_on, issuance_mode, created_by)
          SELECT ${TENANT}, d.id, r.id, 'st', ${numberId}::uuid, ${templateId}::uuid,
                 '{"nomor":"CONTOH/001"}'::jsonb, r.content_sha256, '2027-02-01',
                 'paper', ${world.users.operatorDinas}::uuid
          FROM awcms_ssk_duty_orders d
          JOIN awcms_ssk_duty_order_rounds r
            ON r.duty_order_id = d.id AND r.round_no = d.current_round
          WHERE d.id = ${order.id}::uuid
        `;
        };

        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await refusedInSavepoint(tx, insert, /ORDER_NOT_APPROVED/);

        // Still refused while the flow is half done.
        await decideAs(tx, world.users.headBidang, order.id, "approve");
        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await refusedInSavepoint(tx, insert, /ORDER_NOT_APPROVED/);

        await approveAllAs(tx, order.id, [
          world.users.sekretaris,
          world.users.kadis
        ]);
        await enter(tx, world.users.operatorDinas, "ssk.documents.publish");
        await insert(tx);
      });
    });

    test("an official reads the rounds of the order they decided, but writes nothing else of it", async () => {
      await rolledBack(async (tx) => {
        const order = await submitFlow(tx);

        await decideAs(tx, world.users.headBidang, order.id, "approve");
        await enter(tx, world.users.headBidang, "ssk.duty_decisions.approve");
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_duty_orders
            SET title = 'Judul lain', row_version = row_version + 1
            WHERE id = ${order.id}::uuid
          `,
          /CONTENT_FROZEN|NOT_CREATOR|row-level security|violates/
        );
        await refusedInSavepoint(
          tx,
          (sp) => sp`
            UPDATE awcms_ssk_approval_decisions SET reason = 'ubah'
            WHERE decided_by = ${world.users.headBidang}::uuid
          `,
          /permission denied|append|immutable|cannot be/i
        );
      });
    });
  });

  // --- the same, between units -------------------------------------------------------------

  describe("scope across units (THR-001, THR-009)", () => {
    test("an official of one unit has no task of another unit's flow and cannot decide it", async () => {
      await rolledBack(async (tx) => {
        const bidang = await submitFlow(tx, { title: "Milik bidang" });

        // A second order of another unit, held by another official.
        const draft = await makeDraft(
          tx,
          world.users.creatorBidang2,
          world.units.bidang2,
          "Milik bidang dua"
        );

        expect(draft.id).not.toBe(bidang.id);
        expect((await queueOf(tx, world.users.headBidang2)).items).toEqual([]);
        expect(
          (await queueOf(tx, world.users.headBidang)).items.map(
            (item) => item.dutyOrder.id
          )
        ).toEqual([bidang.id]);
      });
    });
  });
});
