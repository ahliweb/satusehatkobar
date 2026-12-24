/**
 * Submission and round formation of Satu Sehat Kobar, database layer (issue S1/15).
 *
 * Runs the application code of the submission and the cancellation as the runtime
 * role of an ephemeral, fully migrated database with FORCE row level security in
 * force, and attacks the same tables with statements that skip the application, to
 * prove the database refuses what the application never sends.
 *
 * Tests, by catalogue id (docs/ssk/katalog/kebutuhan.md):
 *   TST-011-1  a complete draft is submitted: in review, content frozen, one round.
 *   TST-011-2  a resubmission is the next round with steps of its own; the earlier
 *              round keeps its steps. The order is returned by a real decision. (The
 *              refusal of a decision on the old round: ssk-decision-db.)
 *   TST-012-1  the creator cancels with a reason; the order stays readable.
 *   TST-012-2  an issued order is not cancelled; it is revoked.
 *   TST-013-1  the timeline names the steps of the round under review and, after a
 *              cancellation, the cancellation. (Decisions: ssk-decision-db.)
 *   TST-013-2  somebody who is not the creator, an executor or a step holder finds
 *              nothing.
 *   TST-014-1  a round is formed from the flow in force on the day of submission.
 *   TST-014-2  a level without a published flow refuses the submission.
 *   TST-015-1  an order without a cost skips the finance step with its reason.
 *   TST-015-2  the step after the last one before the final is the final one.
 *   TST-040-1  an order from a sub-unit starts with the head of that unit.
 *   TST-040-2  an order made for the institution itself skips the sub-unit step.
 *   TST-040-3  one person who heads the administration unit is asked once.
 *   And the gap of S1/12 (REQ-034, REQ-035): a round never holds a full employee
 *   number or an amount; the parts that do are read only under their own permission.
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
  decideAs,
  endRequest,
  enter,
  readyOrder,
  refusedInSavepoint,
  rolledBack,
  seedApprovalWorld,
  seedOfficeHolder,
  submit,
  TENANT,
  type ApprovalWorld
} from "./ssk-approval-fixtures";
import {
  seedPublishedPolicy,
  seedPublishedTemplate
} from "./ssk-version-fixtures";
import { resetDatabaseCircuitBreakerForTests } from "../../src/lib/database/circuit-breaker";
import { withTenantOrThrow } from "../../src/lib/database/tenant-context";
import {
  cancelDutyOrder,
  updateDutyOrder
} from "../../src/modules/ssk/application/duty-order-draft";
import {
  getDutyOrder,
  getDutyOrderTimeline
} from "../../src/modules/ssk/application/duty-order-directory";
import { issueDocuments } from "../../src/modules/ssk/application/document-issue";
import { previewApprovalSteps } from "../../src/modules/ssk/application/duty-order-approval";
import {
  changedSections,
  contentSha256,
  maskEmployeeNumber,
  reconstructRoundSnapshot,
  splitSnapshot
} from "../../src/modules/ssk/domain/duty-order-snapshot";
import type { CanonicalValue } from "../../src/modules/ssk/domain/duty-order-snapshot";

const suite = integrationEnabled ? describe : describe.skip;

let world: ApprovalWorld;

suite(
  "ssk submission and round formation, database layer (issue S1/15)",
  () => {
    beforeAll(async () => {
      await setupIntegrationDatabase();
      await resetDatabase();
      world = await seedApprovalWorld();
      await seedPublishedTemplate(getAdminSql(), {
        tenantId: TENANT,
        drafter: world.users.auditor,
        publisher: world.users.kadis,
        effectiveFrom: "2026-01-01"
      });
    });

    afterEach(() => {
      resetDatabaseCircuitBreakerForTests();
    });

    afterAll(async () => {
      await teardownIntegrationDatabase();
    });

    /** The steps a submission formed, as `role:state` or `role:skipped(reason)`. */
    function shape(
      steps: readonly {
        roleKey: string;
        state: string;
        skipReason: string | null;
      }[]
    ): string[] {
      return steps.map((step) =>
        step.state === "skipped"
          ? `${step.roleKey}:skipped(${step.skipReason})`
          : `${step.roleKey}:${step.state}`
      );
    }

    async function submitOk(
      tx: Bun.TransactionSQL,
      userId: string,
      order: { id: string; rowVersion: number }
    ) {
      const result = await submit(tx, userId, order.id, order.rowVersion);

      if (result.outcome !== "ok") {
        throw new Error(`submit refused: ${JSON.stringify(result)}`);
      }

      return result.submission;
    }

    // --- REQ-011: submission ------------------------------------------------------------

    describe("submission (REQ-011)", () => {
      test("TST-011-1: a complete draft is submitted; it is in review, one round exists and its content is frozen", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            true
          );
          const submission = await submitOk(
            tx,
            world.users.creatorBidang,
            order
          );

          expect(submission.status).toBe("in_review");
          expect(submission.round).toBe(1);
          expect(shape(submission.steps)).toEqual([
            "unit_head:open",
            "secretary:waiting",
            "finance_verifier:waiting",
            "final_approver:waiting"
          ]);
          expect(submission.steps[0]!.holderName).toBe("Pejabat Contoh 01");

          const ctx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_orders.update"
          );
          const refused = await updateDutyOrder(tx, ctx, order.id, {
            rowVersion: order.rowVersion + 1,
            title: "Judul yang diubah"
          } as Parameters<typeof updateDutyOrder>[3]);

          expect(refused.outcome).toBe("state_conflict");

          // A writer that skips the application meets the table.
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              UPDATE awcms_ssk_duty_orders
              SET title = 'Judul lain', row_version = row_version + 1
              WHERE id = ${order.id}::uuid
            `;
            },
            /CONTENT_FROZEN/
          );
        });
      });

      test("TST-011-2: a resubmission forms the next round with steps of its own; the earlier round keeps its steps", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );
          const first = await submitOk(tx, world.users.creatorBidang, order);

          expect(first.round).toBe(1);

          // The first official returns the order by a real decision.
          const returned = await decideAs(
            tx,
            world.users.headBidang,
            order.id,
            "return",
            "Lengkapi dasar penugasan sebelum diajukan lagi."
          );

          expect(returned).toMatchObject({
            outcome: "ok",
            dutyOrderStatus: "returned"
          });

          const ctx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_submissions.create"
          );
          const current = await getDutyOrder(tx, ctx, order.id);

          const edited = await updateDutyOrder(
            tx,
            await enter(
              tx,
              world.users.creatorBidang,
              "ssk.duty_orders.update"
            ),
            order.id,
            {
              rowVersion: current?.rowVersion ?? 0,
              title: "Supervisi program Contoh, diperbaiki"
            } as Parameters<typeof updateDutyOrder>[3]
          );

          expect(edited.outcome).toBe("ok");

          const second = await submitOk(tx, world.users.creatorBidang, {
            id: order.id,
            rowVersion:
              edited.outcome === "ok" ? edited.dutyOrder.rowVersion : 0
          });

          expect(second.round).toBe(2);
          expect(second.contentSha256).not.toBe(first.contentSha256);
          expect(shape(second.steps)).toEqual([
            "unit_head:open",
            "secretary:waiting",
            "finance_verifier:skipped(no_cost)",
            "final_approver:waiting"
          ]);

          const rows = (await tx`
          SELECT r.round_no::int AS round_no, count(*)::int AS steps,
                 count(*) FILTER (WHERE s.state = 'open')::int AS open_steps,
                 min(r.changed_sections::text) AS changed
          FROM awcms_ssk_approval_steps s
          JOIN awcms_ssk_duty_order_rounds r ON r.id = s.round_id
          WHERE s.duty_order_id = ${order.id}::uuid
          GROUP BY r.round_no ORDER BY r.round_no
        `) as {
            round_no: number;
            steps: number;
            open_steps: number;
            changed: string;
          }[];

          expect(
            rows.map((row) => [row.round_no, row.steps, row.open_steps])
          ).toEqual([
            [1, 4, 0],
            [2, 4, 1]
          ]);
          expect(rows[0]!.changed).toBe("{}");
          expect(rows[1]!.changed).toBe("{basics}");

          const timeline = await getDutyOrderTimeline(
            tx,
            await enter(tx, world.users.creatorBidang, "ssk.duty_orders.read"),
            order.id
          );

          expect(timeline.changedSections).toEqual(["basics"]);
          expect(timeline.steps).toHaveLength(4);
        });
      });
    });

    // --- REQ-012: cancellation ----------------------------------------------------------

    describe("cancellation (REQ-012)", () => {
      test("TST-012-1: the creator cancels with a reason; the order stays readable and its open steps close", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );

          await submitOk(tx, world.users.creatorBidang, order);

          const ctx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_orders.cancel"
          );
          const current = await getDutyOrder(tx, ctx, order.id);
          const result = await cancelDutyOrder(
            tx,
            ctx,
            order.id,
            current?.rowVersion ?? 0,
            "Kegiatan ditunda oleh pimpinan."
          );

          expect(result.outcome).toBe("ok");

          const readCtx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_orders.read"
          );
          const after = await getDutyOrder(tx, readCtx, order.id);

          expect(after?.status).toBe("cancelled");

          const steps = (await tx`
          SELECT state, count(*)::int AS n FROM awcms_ssk_approval_steps
          WHERE duty_order_id = ${order.id}::uuid GROUP BY state ORDER BY state
        `) as { state: string; n: number }[];

          expect(steps).toEqual([
            { state: "closed", n: 3 },
            { state: "skipped", n: 1 }
          ]);

          const timeline = await getDutyOrderTimeline(tx, readCtx, order.id);
          const cancelled = timeline.events.find(
            (event) => event.kind === "cancelled"
          );

          expect(cancelled?.reason).toBe("Kegiatan ditunda oleh pimpinan.");
          expect(cancelled?.round).toBeNull();
        });
      });

      test("TST-012-1: a reason shorter than ten characters is refused, by the application and by the table", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );

          await submitOk(tx, world.users.creatorBidang, order);

          const ctx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_orders.cancel"
          );
          const current = await getDutyOrder(tx, ctx, order.id);
          const refused = await cancelDutyOrder(
            tx,
            ctx,
            order.id,
            current?.rowVersion ?? 0,
            "Batal"
          );

          expect(refused.outcome).toBe("reason_required");

          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              UPDATE awcms_ssk_duty_orders
              SET status = 'cancelled', cancel_reason = 'Batal',
                  cancelled_at = now(), cancelled_by = ${world.users.creatorBidang}::uuid,
                  row_version = row_version + 1
              WHERE id = ${order.id}::uuid
            `;
            },
            /REASON_REQUIRED|duty_orders_cancel_check/
          );
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              UPDATE awcms_ssk_duty_orders
              SET status = 'cancelled', row_version = row_version + 1
              WHERE id = ${order.id}::uuid
            `;
            },
            /REASON_REQUIRED|duty_orders_cancel_check/
          );
        });
      });

      test("TST-012-2: an issued order is not cancelled; the answer says it is revoked instead", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );

          await submitOk(tx, world.users.creatorBidang, order);

          // The order is approved by its three officials (S1/16) and issued by the
          // letter office (S1/19): an order cannot be `issued` without its ST.
          await approveAllAs(tx, order.id, [
            world.users.headBidang,
            world.users.sekretaris,
            world.users.kadis
          ]);

          const approved = await getDutyOrder(
            tx,
            await enter(tx, world.users.operatorDinas, "ssk.duty_orders.read"),
            order.id
          );
          const issued = await issueDocuments(
            tx,
            await enter(tx, world.users.operatorDinas, "ssk.documents.publish"),
            order.id,
            { datedOn: "2027-02-03", rowVersion: approved?.rowVersion ?? 0 }
          );

          expect(issued.outcome).toBe("ok");
          await endRequest(tx);

          const ctx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_orders.cancel"
          );
          const current = await getDutyOrder(tx, ctx, order.id);
          const refused = await cancelDutyOrder(
            tx,
            ctx,
            order.id,
            current?.rowVersion ?? 0,
            "Kegiatan ditunda oleh pimpinan."
          );

          expect(refused).toEqual({ outcome: "state_conflict", issued: true });

          // A writer that skips the application meets the table.
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              UPDATE awcms_ssk_duty_orders
              SET status = 'cancelled', cancel_reason = 'Kegiatan ditunda oleh pimpinan.',
                  cancelled_at = now(), cancelled_by = ${world.users.creatorBidang}::uuid,
                  row_version = row_version + 1
              WHERE id = ${order.id}::uuid
            `;
            },
            /INVALID_TRANSITION/
          );
        });
      });

      test("only the creator cancels: a colleague of the same unit is refused, and the table refuses the statement too", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );

          await submitOk(tx, world.users.creatorBidang, order);

          // The head of the unit reads the order (a step is his) but did not write it.
          const ctx = await enter(
            tx,
            world.users.headBidang,
            "ssk.duty_orders.read"
          );
          const seen = await getDutyOrder(tx, ctx, order.id);

          expect(seen).not.toBeNull();

          const cancelCtx = await enter(
            tx,
            world.users.headBidang,
            "ssk.duty_orders.cancel"
          );
          const refused = await cancelDutyOrder(
            tx,
            cancelCtx,
            order.id,
            seen?.rowVersion ?? 0,
            "Kegiatan ditunda oleh pimpinan."
          );

          expect(["not_found", "scope_denied"]).toContain(refused.outcome);

          await enter(tx, world.users.headBidang, "ssk.duty_orders.read");
          await refusedInSavepoint(
            tx,
            async (sp) => {
              const rows = (await sp`
              UPDATE awcms_ssk_duty_orders
              SET status = 'cancelled', cancel_reason = 'Kegiatan ditunda oleh pimpinan.',
                  cancelled_at = now(), cancelled_by = ${world.users.headBidang}::uuid,
                  row_version = row_version + 1
              WHERE id = ${order.id}::uuid
              RETURNING id
            `) as unknown[];

              // Row level security may answer "no row" instead of a guard message.
              if (rows.length === 0) {
                throw new Error(
                  "NOT_CREATOR: no row is updatable for this actor"
                );
              }
            },
            /NOT_CREATOR|row-level security|violates/
          );
        });
      });
    });

    // --- REQ-013: who sees what ---------------------------------------------------------

    describe("reading (REQ-013)", () => {
      test("TST-013-1: the timeline of a submitted order names the steps under review by role and holder, never a number", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            true
          );

          await submitOk(tx, world.users.creatorBidang, order);

          const timeline = await getDutyOrderTimeline(
            tx,
            await enter(tx, world.users.creatorBidang, "ssk.duty_orders.read"),
            order.id
          );

          expect(timeline.steps.map((step) => step.roleKey)).toEqual([
            "unit_head",
            "secretary",
            "finance_verifier",
            "final_approver"
          ]);
          expect(timeline.events.map((event) => event.kind)).toEqual([
            "created",
            "submitted"
          ]);
          expect(JSON.stringify(timeline)).not.toMatch(/9900000000|997000\d\d/);
        });
      });

      test("TST-013-2: somebody who is not the creator, an executor or a holder of a step finds nothing", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );

          await submitOk(tx, world.users.creatorBidang, order);

          for (const user of [world.users.otherPkm, world.users.creatorRs]) {
            const ctx = await enter(tx, user, "ssk.duty_orders.read");

            expect(await getDutyOrder(tx, ctx, order.id)).toBeNull();

            const rows = (await tx`
            SELECT id FROM awcms_ssk_approval_steps WHERE duty_order_id = ${order.id}::uuid
          `) as unknown[];

            expect(rows).toEqual([]);
          }
        });
      });
    });

    // --- ALG-003: formation of the steps -------------------------------------------------

    describe("the steps of a round (REQ-014, REQ-015, REQ-040)", () => {
      test("TST-014-1: a round is formed from the flow in force on the day of submission, never from one that starts later", async () => {
        const sql = getAdminSql();
        const tomorrow = (
          (await sql`
            SELECT (((now() AT TIME ZONE 'Asia/Jakarta')::date) + 1)::text AS tomorrow
          `) as { tomorrow: string }[]
        )[0]!.tomorrow;

        // Version 2 of the flow of the department starts tomorrow, and has one step.
        const v2 = await seedPublishedPolicy(sql, {
          tenantId: TENANT,
          drafter: world.users.auditor,
          publisher: world.users.kadis,
          orgLevel: "dinas",
          effectiveFrom: tomorrow
        });

        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            true
          );
          const submission = await submitOk(
            tx,
            world.users.creatorBidang,
            order
          );

          // Version 1 has four steps; version 2 would have had one.
          expect(submission.steps).toHaveLength(4);

          const round = (await tx`
          SELECT policy_id FROM awcms_ssk_duty_order_rounds
          WHERE duty_order_id = ${order.id}::uuid
        `) as { policy_id: string }[];

          expect(round[0]!.policy_id).toBe(world.policies.dinas);
          expect(round[0]!.policy_id).not.toBe(v2);

          // The preview, which writes nothing, applies the same flow.
          const ctx = await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_orders.read"
          );
          const other = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false,
            "Supervisi kedua Contoh"
          );
          const preview = await previewApprovalSteps(
            tx,
            ctx,
            other.id,
            "dinas"
          );

          expect(preview.outcome).toBe("ok");
          expect(preview.outcome === "ok" ? preview.steps : []).toHaveLength(4);
        });

        // A writer that skips the application and pins the later flow is refused.
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false,
            "Supervisi ketiga Contoh"
          );

          await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_submissions.create"
          );
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              INSERT INTO awcms_ssk_duty_order_rounds
                (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
              VALUES (${TENANT}, ${order.id}::uuid, 1, ${v2}::uuid, '{}'::jsonb,
                      ${"0".repeat(64)}, ${world.users.creatorBidang}::uuid)
            `;
            },
            /POLICY_MISMATCH/
          );
        });
      });

      test("TST-014-2: a level without a published flow refuses the submission, and nothing is written", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorRs,
            world.units.rs,
            [world.employments.execRs],
            false
          );
          const result = await submit(
            tx,
            world.users.creatorRs,
            order.id,
            order.rowVersion
          );

          expect(result.outcome).toBe("policy_not_published");

          const ctx = await enter(
            tx,
            world.users.creatorRs,
            "ssk.duty_orders.read"
          );
          const after = await getDutyOrder(tx, ctx, order.id);

          expect(after?.status).toBe("draft");

          const rows = (await tx`
          SELECT (SELECT count(*) FROM awcms_ssk_duty_order_rounds
                  WHERE duty_order_id = ${order.id}::uuid)::int AS rounds,
                 (SELECT count(*) FROM awcms_ssk_approval_steps
                  WHERE duty_order_id = ${order.id}::uuid)::int AS steps
        `) as { rounds: number; steps: number }[];

          expect(rows[0]).toEqual({ rounds: 0, steps: 0 });

          const preview = await previewApprovalSteps(
            tx,
            ctx,
            order.id,
            "rumah_sakit"
          );

          expect(preview.outcome).toBe("policy_not_published");
        });
      });

      test("TST-015-1: an order without a cost skips the finance step and says why; the step is in nobody's queue", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );
          const submission = await submitOk(
            tx,
            world.users.creatorBidang,
            order
          );

          expect(shape(submission.steps)).toEqual([
            "unit_head:open",
            "secretary:waiting",
            "finance_verifier:skipped(no_cost)",
            "final_approver:waiting"
          ]);

          const skipped = submission.steps.find(
            (step) => step.state === "skipped"
          );

          expect(skipped?.holderName).toBeNull();

          const rows = (await tx`
          SELECT planned_holder_id FROM awcms_ssk_approval_steps
          WHERE duty_order_id = ${order.id}::uuid AND state = 'skipped'
        `) as { planned_holder_id: string | null }[];

          expect(rows).toEqual([{ planned_holder_id: null }]);
        });
      });

      test("TST-015-2: with a cost the finance step runs; without one the step after the secretary is the final approver", async () => {
        await rolledBack(async (tx) => {
          const withCost = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            true
          );
          const costed = await submitOk(
            tx,
            world.users.creatorBidang,
            withCost
          );
          const runs = (list: typeof costed.steps) =>
            list
              .filter((step) => step.state !== "skipped")
              .map((step) => step.roleKey);

          expect(runs(costed.steps)).toEqual([
            "unit_head",
            "secretary",
            "finance_verifier",
            "final_approver"
          ]);

          const without = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false,
            "Supervisi tanpa biaya Contoh"
          );
          const plain = await submitOk(tx, world.users.creatorBidang, without);

          expect(runs(plain.steps)).toEqual([
            "unit_head",
            "secretary",
            "final_approver"
          ]);
          expect(plain.steps.at(-1)).toMatchObject({
            roleKey: "final_approver",
            state: "waiting",
            isFinal: true
          });
        });
      });

      test("TST-040-1: an order made from a sub-unit of a health centre starts with the head of that unit", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorPustu,
            world.units.pustu,
            [world.employments.execPustu],
            false
          );
          const submission = await submitOk(
            tx,
            world.users.creatorPustu,
            order
          );

          expect(shape(submission.steps)).toEqual([
            "unit_head:open",
            "admin_head:waiting",
            "finance_verifier:skipped(no_cost)",
            "final_approver:waiting"
          ]);
          expect(submission.steps[0]!.holderName).toBe("Pejabat Contoh 05");
        });
      });

      test("TST-040-2: an order made for the health centre itself skips the sub-unit step, and the administration head is first", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorPkm,
            world.units.pkm,
            [world.employments.execPkm],
            false
          );
          const submission = await submitOk(tx, world.users.creatorPkm, order);

          expect(shape(submission.steps)).toEqual([
            "unit_head:skipped(not_subunit)",
            "admin_head:open",
            "finance_verifier:skipped(no_cost)",
            "final_approver:waiting"
          ]);
          expect(submission.steps[1]!.holderName).toBe("Pejabat Contoh 06");
        });
      });

      test("TST-040-3: when one person heads the administration unit and is its administration head, he is asked once", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorTu,
            world.units.tu,
            [world.employments.execTu],
            false
          );
          const submission = await submitOk(tx, world.users.creatorTu, order);

          expect(shape(submission.steps)).toEqual([
            "unit_head:skipped(same_officer)",
            "admin_head:open",
            "finance_verifier:skipped(no_cost)",
            "final_approver:waiting"
          ]);
          expect(submission.steps[1]!.holderName).toBe("Pejabat Contoh 06");

          // The finance step is never merged this way, even for one person (ALG-003).
          const withCost = await readyOrder(
            tx,
            world.users.creatorTu,
            world.units.tu,
            [world.employments.execTu],
            true,
            "Supervisi berbiaya Contoh"
          );
          const costed = await submitOk(tx, world.users.creatorTu, withCost);

          expect(shape(costed.steps)).toEqual([
            "unit_head:skipped(same_officer)",
            "admin_head:open",
            "finance_verifier:waiting",
            "final_approver:waiting"
          ]);
        });
      });

      test("the creator and the executors never hold a step of their own order; an acting holder precedes the definitive one; no one left is NO_ELIGIBLE_APPROVER", async () => {
        // The head of the unit is the only executor: nobody else holds the first step.
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang2,
            world.units.bidang2,
            [world.employments.headBidang2],
            false
          );
          const result = await submit(
            tx,
            world.users.creatorBidang2,
            order.id,
            order.rowVersion
          );

          expect(result).toMatchObject({
            outcome: "no_eligible_approver",
            stepNo: 1,
            roleKey: "unit_head"
          });

          const rows = (await tx`
          SELECT (SELECT count(*) FROM awcms_ssk_duty_order_rounds
                  WHERE duty_order_id = ${order.id}::uuid)::int AS rounds,
                 (SELECT status FROM awcms_ssk_duty_orders WHERE id = ${order.id}::uuid) AS status
        `) as { rounds: number; status: string }[];

          expect(rows[0]).toEqual({ rounds: 0, status: "draft" });
        });

        // A Plh for the same unit takes the step (the one fixture that changes the world).
        await seedOfficeHolder(
          world.units.bidang2,
          world.users.plhBidang,
          world.users.auditor,
          "unit_head",
          "acting_absent"
        );

        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang2,
            world.units.bidang2,
            [world.employments.headBidang2],
            false
          );
          const submission = await submitOk(
            tx,
            world.users.creatorBidang2,
            order
          );

          expect(submission.steps[0]).toMatchObject({
            roleKey: "unit_head",
            state: "open",
            holderName: "Pejabat Contoh 09",
            capacity: "acting_absent"
          });
        });

        // With another executor the acting holder still precedes the definitive one.
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang2,
            world.units.bidang2,
            [world.employments.execBidang],
            false,
            "Supervisi Plh Contoh"
          );
          const submission = await submitOk(
            tx,
            world.users.creatorBidang2,
            order
          );

          expect(submission.steps[0]).toMatchObject({
            holderName: "Pejabat Contoh 09",
            capacity: "acting_absent"
          });
        });
      });

      test("a writer that skips the application writes no step the plan does not form, and no step apart from a round", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );

          await submitOk(tx, world.users.creatorBidang, order);

          const round = (await tx`
          SELECT id FROM awcms_ssk_duty_order_rounds WHERE duty_order_id = ${order.id}::uuid
        `) as { id: string }[];
          const unit = world.units.bidang;

          // A second open step of the same round: not planned.
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              INSERT INTO awcms_ssk_approval_steps
                (tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state, created_by)
              VALUES (${TENANT}, ${round[0]!.id}::uuid, ${order.id}::uuid, 9, 'unit_head',
                      ${unit}::uuid, 'open', ${world.users.creatorBidang}::uuid)
            `;
            },
            /STEP_NOT_PLANNED|violates|duplicate/
          );

          // A step of an old round, written later in the same kind of request.
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              INSERT INTO awcms_ssk_approval_steps
                (tenant_id, round_id, duty_order_id, step_no, role_key, unit_id, state, created_by)
              VALUES (${TENANT}, ${round[0]!.id}::uuid, ${order.id}::uuid, 1, 'unit_head',
                      ${unit}::uuid, 'waiting', ${world.users.creatorBidang}::uuid)
            `;
            },
            /STEP_NOT_PLANNED|violates|duplicate/
          );

          // The state or the identity of a step is not changed by hand.
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              UPDATE awcms_ssk_approval_steps SET state = 'approved'
              WHERE duty_order_id = ${order.id}::uuid AND state = 'open'
            `;
            },
            /INVALID_TRANSITION|row-level security|violates/
          );
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              UPDATE awcms_ssk_approval_steps SET role_key = 'final_approver'
              WHERE duty_order_id = ${order.id}::uuid
            `;
            },
            /INVALID_TRANSITION|row-level security|violates/
          );
        });
      });
    });

    // --- REQ-034, REQ-035: what a round keeps -------------------------------------------

    describe("what a round keeps (REQ-034, REQ-035; the gap of S1/12)", () => {
      async function submittedOrder(tx: Bun.TransactionSQL) {
        const order = await readyOrder(
          tx,
          world.users.creatorBidang,
          world.units.bidang,
          [world.employments.execBidang],
          true
        );

        await submitOk(tx, world.users.creatorBidang, order);

        return order;
      }

      test("the snapshot of a round holds no full employee number and no amount, for any reader", async () => {
        await rolledBack(async (tx) => {
          const order = await submittedOrder(tx);

          for (const [user, key] of [
            [world.users.creatorBidang, "ssk.duty_orders.read"],
            [world.users.headBidang, "ssk.duty_orders.read"],
            [world.users.creatorBidang, "ssk.duty_costs.read"],
            [world.users.creatorBidang, "ssk.documents.read"]
          ] as const) {
            await enter(tx, user, key);

            const rows = (await tx`
            SELECT snapshot::text AS text FROM awcms_ssk_duty_order_rounds
            WHERE duty_order_id = ${order.id}::uuid
          `) as { text: string }[];

            if (rows.length === 0) {
              continue;
            }

            expect(rows[0]!.text).not.toMatch(/990000000000000101/);
            expect(rows[0]!.text).not.toMatch(/employeeNumber/);
            expect(rows[0]!.text).not.toMatch(
              /"costs"|unitPrice|250000|300000/
            );
            expect(rows[0]!.text).toContain(`${"•".repeat(14)}0101`);
            // The institution of the executor, for the travel order; no account.
            expect(JSON.parse(rows[0]!.text).members[0]).toMatchObject({
              unitName: "Kantor bidang",
              institutionName: "Kantor d0"
            });
            expect(rows[0]!.text).not.toMatch(/budgetCodes|Sumber Contoh/);
          }
        });
      });

      test("a reader without a cost permission and without the document permission reads no part of a round", async () => {
        await rolledBack(async (tx) => {
          const order = await submittedOrder(tx);

          for (const [user, key] of [
            [world.users.creatorBidang, "ssk.duty_orders.read"],
            [world.users.headBidang, "ssk.duty_orders.read"],
            [world.users.operatorDinas, "ssk.duty_orders.read"],
            [world.users.otherPkm, "ssk.documents.read"]
          ] as const) {
            await enter(tx, user, key);

            const rows = (await tx`
            SELECT id FROM awcms_ssk_duty_order_round_parts
            WHERE duty_order_id = ${order.id}::uuid
          `) as unknown[];

            expect(rows).toEqual([]);
          }
        });
      });

      test("the costs part is read with a cost permission only, and the identities part with the document permission only", async () => {
        await rolledBack(async (tx) => {
          const order = await submittedOrder(tx);

          await enter(tx, world.users.creatorBidang, "ssk.duty_costs.read");

          const costs = (await tx`
          SELECT part_kind, content::text AS text FROM awcms_ssk_duty_order_round_parts
          WHERE duty_order_id = ${order.id}::uuid ORDER BY part_kind
        `) as { part_kind: string; text: string }[];

          expect(costs.map((row) => row.part_kind)).toEqual(["costs"]);
          expect(costs[0]!.text).toContain("550000.00");

          await enter(tx, world.users.creatorBidang, "ssk.documents.read");

          const identities = (await tx`
          SELECT part_kind, content::text AS text FROM awcms_ssk_duty_order_round_parts
          WHERE duty_order_id = ${order.id}::uuid ORDER BY part_kind
        `) as { part_kind: string; text: string }[];

          expect(identities.map((row) => row.part_kind)).toEqual([
            "identities"
          ]);
          expect(identities[0]!.text).toContain("990000000000000101");
          // What the journey is charged to is there for the travel order, no amount is
          // (ALG-009 item 10). These costs name no account, so the source stands in.
          expect(JSON.parse(identities[0]!.text)).toEqual([
            {
              sortNo: 1,
              employeeNumber: "990000000000000101",
              budgetCodes: ["Sumber Contoh"]
            }
          ]);

          // Another unit's cost permission reaches neither part (the order is out of reach).
          await enter(tx, world.users.creatorBidang2, "ssk.duty_costs.read");

          const foreign = (await tx`
          SELECT id FROM awcms_ssk_duty_order_round_parts
          WHERE duty_order_id = ${order.id}::uuid
        `) as unknown[];

          expect(foreign).toEqual([]);
        });
      });

      test("the stored hash is the hash of the snapshot put back together from its three pieces", async () => {
        await rolledBack(async (tx) => {
          const order = await submittedOrder(tx);

          // Both permissions are needed to put it together, and the table lets a
          // reader hold one context at a time: read the three pieces one by one.
          const masked = (await (async () => {
            await enter(tx, world.users.creatorBidang, "ssk.duty_orders.read");

            return tx`
            SELECT snapshot, content_sha256 FROM awcms_ssk_duty_order_rounds
            WHERE duty_order_id = ${order.id}::uuid
          `;
          })()) as { snapshot: CanonicalValue; content_sha256: string }[];

          await enter(tx, world.users.creatorBidang, "ssk.duty_costs.read");
          const costs = (await tx`
          SELECT content FROM awcms_ssk_duty_order_round_parts
          WHERE duty_order_id = ${order.id}::uuid AND part_kind = 'costs'
        `) as { content: CanonicalValue }[];

          await enter(tx, world.users.creatorBidang, "ssk.documents.read");
          const identities = (await tx`
          SELECT content FROM awcms_ssk_duty_order_round_parts
          WHERE duty_order_id = ${order.id}::uuid AND part_kind = 'identities'
        `) as { content: CanonicalValue }[];

          const full = reconstructRoundSnapshot({
            masked: masked[0]!.snapshot,
            identities: identities[0]!.content,
            costs: costs[0]!.content
          });

          expect(contentSha256(full)).toBe(masked[0]!.content_sha256);
        });
      });

      test("a writer that skips the application cannot store a full number or an amount in a snapshot", async () => {
        await rolledBack(async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            false
          );

          await enter(
            tx,
            world.users.creatorBidang,
            "ssk.duty_submissions.create"
          );

          for (const snapshot of [
            { members: [{ sortNo: 1, employeeNumber: "990000000000000101" }] },
            { members: [], costs: { lines: [], total: "1.00" } }
          ]) {
            await refusedInSavepoint(
              tx,
              async (sp) => {
                await sp`
                INSERT INTO awcms_ssk_duty_order_rounds
                  (tenant_id, duty_order_id, round_no, policy_id, snapshot, content_sha256, created_by)
                VALUES (${TENANT}, ${order.id}::uuid, 1, ${world.policies.dinas}::uuid,
                        ${snapshot}::jsonb, ${"0".repeat(64)},
                        ${world.users.creatorBidang}::uuid)
              `;
              },
              /snapshot_masked_check/
            );
          }
        });
      });

      test("a part is written with its round only: later, by another user, or without the cost permission, it is refused; it never changes", async () => {
        // One committed submission, so a later request has a round of its own to attack.
        let orderId = "";
        let roundId = "";

        await withTenantOrThrow(getRuntimeSql(), TENANT, async (tx) => {
          const order = await readyOrder(
            tx,
            world.users.creatorBidang,
            world.units.bidang,
            [world.employments.execBidang],
            true,
            "Supervisi tetap Contoh"
          );

          await submitOk(tx, world.users.creatorBidang, order);
          orderId = order.id;
        });

        await rolledBack(async (tx) => {
          await enter(tx, world.users.creatorBidang, "ssk.duty_costs.read");

          const found = (await tx`
          SELECT id FROM awcms_ssk_duty_order_rounds WHERE duty_order_id = ${orderId}::uuid
        `) as { id: string }[];

          roundId = found[0]!.id;

          // Late: the round was written in an earlier transaction.
          await enter(tx, world.users.creatorBidang, "ssk.duty_costs.update");
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              INSERT INTO awcms_ssk_duty_order_round_parts
                (tenant_id, round_id, duty_order_id, part_kind, content, created_by)
              VALUES (${TENANT}, ${roundId}::uuid, ${orderId}::uuid, 'identities',
                      '[]'::jsonb, ${world.users.creatorBidang}::uuid)
            `;
            },
            /ROUND_MISMATCH|row-level security|violates|duplicate/
          );

          // Another user: the policy ties a part to the creator of the round.
          await enter(tx, world.users.headBidang, "ssk.duty_costs.update");
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              INSERT INTO awcms_ssk_duty_order_round_parts
                (tenant_id, round_id, duty_order_id, part_kind, content, created_by)
              VALUES (${TENANT}, ${roundId}::uuid, ${orderId}::uuid, 'identities',
                      '[]'::jsonb, ${world.users.headBidang}::uuid)
            `;
            },
            /row-level security|violates|ROUND_MISMATCH/
          );

          // No update and no delete, whoever asks.
          await enter(tx, world.users.creatorBidang, "ssk.documents.read");
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              UPDATE awcms_ssk_duty_order_round_parts SET content = '[]'::jsonb
              WHERE duty_order_id = ${orderId}::uuid
            `;
            },
            /append-only|permission denied|not allowed|APPEND/i
          );
          await refusedInSavepoint(
            tx,
            async (sp) => {
              await sp`
              DELETE FROM awcms_ssk_duty_order_round_parts
              WHERE duty_order_id = ${orderId}::uuid
            `;
            },
            /append-only|permission denied|not allowed|APPEND/i
          );
        });
      });
    });

    // --- the split, in TypeScript and in the database ------------------------------------

    describe("the split of a snapshot (S1/15 migration and application)", () => {
      const FULL: CanonicalValue = {
        order: { title: "Supervisi Contoh", startsOn: "2027-02-12" },
        members: [
          {
            sortNo: 1,
            employmentId: "e1",
            name: "Pegawai Contoh 01",
            employeeNumber: "990000000000000011"
          },
          {
            sortNo: 2,
            employmentId: "e2",
            name: "Pegawai Contoh 02",
            employeeNumber: "99000012"
          },
          {
            sortNo: 3,
            employmentId: "e3",
            name: "Pegawai Contoh 03",
            employeeNumber: null
          }
        ],
        destinations: [{ sortNo: 1, placeText: "Puskesmas Contoh" }],
        costs: {
          lines: [{ component: "transport", amount: "250000.00" }],
          total: "250000.00"
        }
      };

      test("the database function and the application function split a snapshot the same way", async () => {
        const ts = splitSnapshot(FULL);
        const rows = (await getAdminSql()`
        SELECT masked, identities, costs
        FROM awcms_ssk_split_round_snapshot(${FULL}::jsonb)
      `) as {
          masked: CanonicalValue;
          identities: CanonicalValue;
          costs: CanonicalValue;
        }[];

        expect(rows[0]!.masked).toEqual(ts.masked);
        expect(rows[0]!.identities).toEqual(ts.identities);
        expect(rows[0]!.costs).toEqual(ts.costs);
      });

      test("the database mask and the application mask agree, for long, short, empty and missing numbers", async () => {
        for (const value of [
          "990000000000000011",
          "99000012",
          "1234",
          "  990000000000000011  ",
          "",
          null
        ]) {
          const rows = (await getAdminSql()`
          SELECT awcms_ssk_mask_employee_number(${value}::text) AS masked
        `) as { masked: string | null }[];

          expect(rows[0]!.masked).toBe(maskEmployeeNumber(value));
        }
      });

      test("the pieces put the snapshot back together with the hash it had", () => {
        const parts = splitSnapshot(FULL);

        expect(contentSha256(reconstructRoundSnapshot(parts))).toBe(
          contentSha256(FULL)
        );
        expect(JSON.stringify(parts.masked)).not.toMatch(/9900|employeeNumber/);
        expect(JSON.stringify(parts.masked)).not.toMatch(/"costs"|250000/);
      });

      test("the sections that changed are named, never their content", () => {
        const before = splitSnapshot(FULL);
        const edited = splitSnapshot({
          ...(FULL as Record<string, CanonicalValue>),
          order: {
            title: "Supervisi Contoh, diperbaiki",
            startsOn: "2027-02-12"
          },
          costs: { lines: [], total: "0.00" }
        });

        expect(changedSections(null, before)).toEqual([]);
        expect(changedSections(before, before)).toEqual([]);
        expect(changedSections(before, edited)).toEqual(["basics", "costs"]);
      });
    });
  }
);
